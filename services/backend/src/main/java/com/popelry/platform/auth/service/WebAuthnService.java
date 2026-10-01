package com.popelry.platform.auth.service;

import com.popelry.platform.auth.AuthProperties;
import com.popelry.platform.auth.TokenService;
import com.popelry.platform.auth.repository.ChallengeRepository;
import com.popelry.platform.auth.repository.SessionRepository;
import com.popelry.platform.auth.repository.UserRepository;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import com.yubico.webauthn.AssertionRequest;
import com.yubico.webauthn.AssertionResult;
import com.yubico.webauthn.CredentialRepository;
import com.yubico.webauthn.FinishAssertionOptions;
import com.yubico.webauthn.FinishRegistrationOptions;
import com.yubico.webauthn.RegisteredCredential;
import com.yubico.webauthn.RegistrationResult;
import com.yubico.webauthn.RelyingParty;
import com.yubico.webauthn.StartAssertionOptions;
import com.yubico.webauthn.StartRegistrationOptions;
import com.yubico.webauthn.data.ByteArray;
import com.yubico.webauthn.data.PublicKeyCredential;
import com.yubico.webauthn.data.PublicKeyCredentialCreationOptions;
import com.yubico.webauthn.data.PublicKeyCredentialDescriptor;
import com.yubico.webauthn.data.PublicKeyCredentialParameters;
import com.yubico.webauthn.data.PublicKeyCredentialRequestOptions;
import com.yubico.webauthn.data.PublicKeyCredentialType;
import com.yubico.webauthn.data.RelyingPartyIdentity;
import com.yubico.webauthn.data.UserIdentity;
import com.yubico.webauthn.data.UserVerificationRequirement;
import com.yubico.webauthn.data.exception.Base64UrlException;
import com.yubico.webauthn.exception.AssertionFailedException;
import com.yubico.webauthn.exception.RegistrationFailedException;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Passkey (WebAuthn) registration and assertion.
 *
 * <p>Verification is delegated to Yubico's server library rather than hand-rolled. The verify path
 * parses CBOR, checks {@code clientDataJSON}, and verifies an ES256/RS256 signature over
 * authenticator data — code where a subtle mistake fails <em>open</em>, and the answer to "we wrote
 * it ourselves" on a second factor is no.
 *
 * <p>What this class owns is the part the library cannot know: which user an assertion belongs to,
 * single-use challenges, and the signature-count check that detects a cloned authenticator.
 */
@Service
public class WebAuthnService {

  private static final int CHALLENGE_TTL_SECONDS = 300;

  private final ChallengeRepository challenges;
  private final UserRepository users;
  private final SessionRepository sessions;
  private final SessionIssuer issuer;
  private final TokenService tokens;
  private final AuthProperties properties;
  private final RelyingParty relyingParty;

  public WebAuthnService(
      ChallengeRepository challenges,
      UserRepository users,
      SessionRepository sessions,
      SessionIssuer issuer,
      TokenService tokens,
      AuthProperties properties) {
    this.challenges = challenges;
    this.users = users;
    this.sessions = sessions;
    this.issuer = issuer;
    this.tokens = tokens;
    this.properties = properties;

    AuthProperties.WebAuthn config = properties.getWebauthn();
    this.relyingParty =
        RelyingParty.builder()
            .identity(
                RelyingPartyIdentity.builder()
                    .id(config.getRpId())
                    .name(config.getRpName())
                    .build())
            .credentialRepository(new JdbcCredentialRepository())
            .origins(Set.copyOf(config.getOrigins()))
            .allowUntrustedAttestation(config.isAllowUntrustedAttestation())
            // A counter that goes backwards is a cloned authenticator. The library rejects it.
            .validateSignatureCounter(true)
            .build();
  }

  // ----------------------------------------------------------- registration

  /** Returns the creation options to hand to {@code navigator.credentials.create()}. */
  @Transactional
  public CreationRequest startRegistration(UUID userId, String credentialName) {
    UserRepository.Account account = requireAccount(userId);
    UserIdentity user =
        UserIdentity.builder()
            .name(userId.toString())
            .displayName(displayName(account))
            .id(userHandle(userId))
            .build();

    PublicKeyCredentialCreationOptions options =
        relyingParty.startRegistration(StartRegistrationOptions.builder().user(user).build());

    challenges.insertWebAuthnChallenge(
        userId,
        challengeOf(options),
        "REGISTRATION",
        Instant.now().plusSeconds(CHALLENGE_TTL_SECONDS));

    try {
      return new CreationRequest(options.toCredentialsCreateJson(), credentialName);
    } catch (com.fasterxml.jackson.core.JsonProcessingException e) {
      throw new IllegalStateException("Could not serialise the WebAuthn creation options", e);
    }
  }

  @Transactional
  public void finishRegistration(UUID userId, String responseJson, String credentialName) {
    ChallengeRepository.WebAuthnChallengeRow challenge = requireChallenge(userId, "REGISTRATION");

    try {
      PublicKeyCredential<
              com.yubico.webauthn.data.AuthenticatorAttestationResponse,
              com.yubico.webauthn.data.ClientRegistrationExtensionOutputs>
          response = PublicKeyCredential.parseRegistrationResponseJson(responseJson);

      RegistrationResult result =
          relyingParty.finishRegistration(
              FinishRegistrationOptions.builder()
                  .request(creationOptionsFor(userId, challenge))
                  .response(response)
                  .build());

      challenges.consumeWebAuthnChallenge(challenge.id());

      challenges.insertWebAuthnCredential(
          userId,
          result.getKeyId().getId().getBase64Url(),
          result.getPublicKeyCose().getBytes(),
          result.getSignatureCount(),
          List.of(),
          credentialName);

      // Registering a passkey is an enrolment, so the account is now MFA-capable. Done here rather
      // than in the controller so a second caller cannot store a credential without enabling it.
      users.setMfaEnabled(userId, true, "WEBAUTHN");
    } catch (RegistrationFailedException e) {
      throw new BusinessRuleException(
          ErrorCode.UNAUTHENTICATED, "That passkey could not be registered. Please try again.");
    } catch (IOException e) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR, "The passkey response could not be parsed");
    }
  }

  // -------------------------------------------------------------- assertion

  /** Returns the request options to hand to {@code navigator.credentials.get()}. */
  @Transactional
  public AssertionRequestOptions startAssertion(String mfaToken) {
    UUID userId = subjectOf(mfaToken);
    requireAccount(userId);
    if (challenges.webAuthnCredentials(userId).isEmpty()) {
      throw new BusinessRuleException(
          ErrorCode.MFA_REQUIRED, "No passkey is registered for this account");
    }

    AssertionRequest request =
        relyingParty.startAssertion(
            StartAssertionOptions.builder()
                .username(userId.toString())
                .userVerification(UserVerificationRequirement.PREFERRED)
                .build());

    PublicKeyCredentialRequestOptions options = request.getPublicKeyCredentialRequestOptions();
    challenges.insertWebAuthnChallenge(
        userId,
        challengeOf(options),
        "ASSERTION",
        Instant.now().plusSeconds(CHALLENGE_TTL_SECONDS));

    try {
      return new AssertionRequestOptions(options.toCredentialsGetJson());
    } catch (com.fasterxml.jackson.core.JsonProcessingException e) {
      throw new IllegalStateException("Could not serialise the WebAuthn request options", e);
    }
  }

  @Transactional
  public SessionIssuer.IssuedSession finishAssertion(
      String mfaToken, String responseJson, String userAgent, String ipAddress) {
    UUID userId = subjectOf(mfaToken);
    UserRepository.Account account = requireAccount(userId);
    ChallengeRepository.WebAuthnChallengeRow challenge = requireChallenge(userId, "ASSERTION");

    try {
      PublicKeyCredential<
              com.yubico.webauthn.data.AuthenticatorAssertionResponse,
              com.yubico.webauthn.data.ClientAssertionExtensionOutputs>
          response = PublicKeyCredential.parseAssertionResponseJson(responseJson);

      AssertionResult result =
          relyingParty.finishAssertion(
              FinishAssertionOptions.builder()
                  .request(assertionRequestFor(userId, challenge))
                  .response(response)
                  .build());

      if (!result.isSuccess()) {
        throw new BusinessRuleException(
            ErrorCode.UNAUTHENTICATED, "The passkey assertion was not accepted");
      }

      challenges.consumeWebAuthnChallenge(challenge.id());
      challenges.updateWebAuthnSignCount(
          result.getCredentialId().getBase64Url(), result.getSignatureCount());

      users.recordSuccessfulLogin(userId);
      sessions.recordLoginAttempt(
          com.popelry.platform.auth.TokenCodec.sha256Hex(userId.toString()),
          account.countryCode(),
          true,
          "MFA_WEBAUTHN",
          ipAddress);

      return issuer.open(account, userAgent, ipAddress);
    } catch (AssertionFailedException e) {
      throw new BusinessRuleException(
          ErrorCode.UNAUTHENTICATED, "The passkey assertion was not accepted");
    } catch (IOException e) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR, "The passkey response could not be parsed");
    }
  }

  public List<String> registeredCredentialIds(UUID userId) {
    return challenges.webAuthnCredentials(userId).stream()
        .map(ChallengeRepository.WebAuthnRow::credentialId)
        .toList();
  }

  // ---------------------------------------------------------------- helpers

  private PublicKeyCredentialCreationOptions creationOptionsFor(
      UUID userId, ChallengeRepository.WebAuthnChallengeRow challenge) {
    AuthProperties.WebAuthn config = properties.getWebauthn();
    UserRepository.Account account = requireAccount(userId);
    return PublicKeyCredentialCreationOptions.builder()
        .rp(RelyingPartyIdentity.builder().id(config.getRpId()).name(config.getRpName()).build())
        .user(
            UserIdentity.builder()
                .name(userId.toString())
                .displayName(displayName(account))
                .id(userHandle(userId))
                .build())
        .challenge(base64Url(challenge.challenge()))
        .pubKeyCredParams(
            List.of(
                PublicKeyCredentialParameters.builder()
                    .alg(com.yubico.webauthn.data.COSEAlgorithmIdentifier.ES256)
                    .type(PublicKeyCredentialType.PUBLIC_KEY)
                    .build(),
                PublicKeyCredentialParameters.builder()
                    .alg(com.yubico.webauthn.data.COSEAlgorithmIdentifier.RS256)
                    .type(PublicKeyCredentialType.PUBLIC_KEY)
                    .build()))
        .build();
  }

  private AssertionRequest assertionRequestFor(
      UUID userId, ChallengeRepository.WebAuthnChallengeRow challenge) {
    AuthProperties.WebAuthn config = properties.getWebauthn();
    return AssertionRequest.builder()
        .publicKeyCredentialRequestOptions(
            PublicKeyCredentialRequestOptions.builder()
                .challenge(base64Url(challenge.challenge()))
                .rpId(config.getRpId())
                .build())
        .username(userId.toString())
        .build();
  }

  private ChallengeRepository.WebAuthnChallengeRow requireChallenge(UUID userId, String kind) {
    return challenges
        .latestActiveChallenge(userId, kind)
        .orElseThrow(
            () ->
                new BusinessRuleException(
                    ErrorCode.UNAUTHENTICATED, "The WebAuthn challenge has expired. Start again."));
  }

  private UUID subjectOf(String mfaToken) {
    try {
      return tokens.verifyMfaToken(mfaToken);
    } catch (JwtException e) {
      throw new BusinessRuleException(
          ErrorCode.MFA_REQUIRED, "The MFA challenge has expired. Please sign in again.");
    }
  }

  private UserRepository.Account requireAccount(UUID userId) {
    return users
        .findById(userId)
        .orElseThrow(() -> new BusinessRuleException(ErrorCode.NOT_FOUND, "No such account"));
  }

  private static String displayName(UserRepository.Account account) {
    if (account.email() != null) {
      return account.email();
    }
    return account.phone() == null ? account.id().toString() : account.phone();
  }

  private static String challengeOf(PublicKeyCredentialCreationOptions options) {
    return options.getChallenge().getBase64Url();
  }

  private static String challengeOf(PublicKeyCredentialRequestOptions options) {
    return options.getChallenge().getBase64Url();
  }

  /**
   * Stored credential ids and challenges are base64url by construction. A malformed one is
   * corrupted data, not client input, so it fails loudly rather than being caught as a bad request.
   */
  private static ByteArray base64Url(String value) {
    try {
      return ByteArray.fromBase64Url(value);
    } catch (Base64UrlException e) {
      throw new IllegalStateException("Stored WebAuthn value is not base64url", e);
    }
  }

  private static ByteArray userHandle(UUID userId) {
    ByteBuffer buffer = ByteBuffer.allocate(16);
    buffer.putLong(userId.getMostSignificantBits());
    buffer.putLong(userId.getLeastSignificantBits());
    return new ByteArray(buffer.array());
  }

  /**
   * The library's view of our stored credentials.
   *
   * <p>Usernames are our user ids, not emails: an email changes and is PII, and the library only
   * needs a stable string to find the credential.
   */
  private final class JdbcCredentialRepository implements CredentialRepository {

    @Override
    public Set<PublicKeyCredentialDescriptor> getCredentialIdsForUsername(String username) {
      UUID userId = UUID.fromString(username);
      return challenges.webAuthnCredentials(userId).stream()
          .map(
              row ->
                  PublicKeyCredentialDescriptor.builder().id(base64Url(row.credentialId())).build())
          .collect(java.util.stream.Collectors.toSet());
    }

    @Override
    public Optional<ByteArray> getUserHandleForUsername(String username) {
      return Optional.of(userHandle(UUID.fromString(username)));
    }

    @Override
    public Optional<String> getUsernameForUserHandle(ByteArray userHandle) {
      ByteBuffer buffer = ByteBuffer.wrap(userHandle.getBytes());
      if (buffer.remaining() != 16) {
        return Optional.empty();
      }
      return Optional.of(new UUID(buffer.getLong(), buffer.getLong()).toString());
    }

    @Override
    public Optional<RegisteredCredential> lookup(ByteArray credentialId, ByteArray userHandle) {
      return challenges
          .findWebAuthnByCredentialId(credentialId.getBase64Url())
          .map(WebAuthnService.this::toRegisteredCredential);
    }

    @Override
    public Set<RegisteredCredential> lookupAll(ByteArray credentialId) {
      return challenges
          .findWebAuthnByCredentialId(credentialId.getBase64Url())
          .map(row -> Set.of(toRegisteredCredential(row)))
          .orElseGet(Set::of);
    }
  }

  private RegisteredCredential toRegisteredCredential(ChallengeRepository.WebAuthnRow row) {
    return RegisteredCredential.builder()
        .credentialId(base64Url(row.credentialId()))
        .userHandle(userHandle(row.userId()))
        .publicKeyCose(new ByteArray(row.publicKeyCose()))
        .signatureCount(row.signCount())
        .build();
  }

  /** Creation options JSON plus the name the user gave this authenticator. */
  public record CreationRequest(String optionsJson, String credentialName) {}

  /** Request options JSON for an assertion. */
  public record AssertionRequestOptions(String optionsJson) {}
}
