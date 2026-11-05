package com.popelry.platform.auth.service;

import com.popelry.platform.auth.repository.SocialIdentityRepository;
import com.popelry.platform.auth.repository.UserRepository;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Google / Apple sign-in.
 *
 * <p>The provider subject is the identity. The email is used for exactly one thing: linking a
 * first-time social login to an account that already exists with that address, and only when the
 * provider says the address is verified. Merging on an unverified email would let an attacker who
 * can create a social account with a victim's address take over the victim's account.
 */
@Service
public class SocialLoginService {

  private final Map<String, SocialTokenVerifier> verifiers;
  private final SocialIdentityRepository identities;
  private final UserRepository users;
  private final SessionIssuer issuer;

  public SocialLoginService(
      List<SocialTokenVerifier> verifiers,
      SocialIdentityRepository identities,
      UserRepository users,
      SessionIssuer issuer) {
    this.verifiers =
        verifiers.stream()
            .collect(Collectors.toMap(SocialTokenVerifier::provider, Function.identity()));
    this.identities = identities;
    this.users = users;
    this.issuer = issuer;
  }

  @Transactional
  public SessionIssuer.IssuedSession login(
      String provider, String idToken, String countryCode, String userAgent, String ipAddress) {
    SocialTokenVerifier verifier = verifiers.get(provider);
    if (verifier == null) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "Unsupported provider",
          Map.of("supported", verifiers.keySet()));
    }

    SocialTokenVerifier.SocialPrincipal principal = verifier.verify(idToken);

    SocialIdentityRepository.IdentityRow existing =
        identities.find(provider, principal.subject()).orElse(null);

    UUID userId;
    if (existing != null) {
      userId = existing.userId();
      identities.touchLastLogin(provider, principal.subject());
    } else {
      userId = provision(provider, principal, countryCode);
      identities.link(userId, provider, principal.subject(), principal.email());
    }

    UserRepository.Account account =
        users
            .findById(userId)
            .orElseThrow(() -> new BusinessRuleException(ErrorCode.NOT_FOUND, "No such account"));

    if (!account.isActive()) {
      throw new BusinessRuleException(ErrorCode.FORBIDDEN, "This account is not active");
    }

    users.recordSuccessfulLogin(userId);
    return issuer.open(account, userAgent, ipAddress);
  }

  private UUID provision(
      String provider, SocialTokenVerifier.SocialPrincipal principal, String countryCode) {
    users
        .countryConfig(countryCode)
        .filter(UserRepository.CountryConfig::active)
        .orElseThrow(
            () ->
                new BusinessRuleException(
                    ErrorCode.UNSUPPORTED_COUNTRY, "This country is not enabled yet"));

    if (principal.email() != null && principal.emailVerified()) {
      UUID linked =
          users
              .findByEmail(countryCode, principal.email())
              .map(UserRepository.Account::id)
              .orElse(null);
      if (linked != null) {
        return linked;
      }
    }

    String language = "en";
    UUID userId =
        users.create(
            countryCode,
            principal.emailVerified() ? principal.email() : null,
            null,
            null,
            language,
            null,
            // Social provisioning has no form to carry an optional bio or interests; the
            // profile screens can backfill them later.
            null,
            List.of());
    users.assignRole(userId, "CUSTOMER", countryCode);
    if (principal.emailVerified()) {
      users.markEmailVerified(userId);
    }
    return userId;
  }
}
