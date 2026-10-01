package com.popelry.platform.auth.service;

import com.popelry.platform.auth.AuthProperties;
import com.popelry.platform.auth.TokenCodec;
import com.popelry.platform.auth.TokenService;
import com.popelry.platform.auth.repository.SessionRepository;
import com.popelry.platform.auth.repository.UserRepository;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The one place a session is created.
 *
 * <p>Registration, password login, OTP login, social login and MFA step-up all end here, so the
 * claims on the access token and the shape of the refresh family cannot drift between them. A
 * second place that mints tokens is how one flow quietly omits the country claim and country
 * scoping silently stops applying to it.
 */
@Service
public class SessionIssuer {

  private final UserRepository users;
  private final SessionRepository sessions;
  private final TokenService tokens;
  private final AuthProperties properties;

  public SessionIssuer(
      UserRepository users,
      SessionRepository sessions,
      TokenService tokens,
      AuthProperties properties) {
    this.users = users;
    this.sessions = sessions;
    this.tokens = tokens;
    this.properties = properties;
  }

  /** Opens a new family. Used when a session genuinely begins, not on rotation. */
  @Transactional
  public IssuedSession open(UserRepository.Account account, String userAgent, String ipAddress) {
    UUID familyId = UUID.randomUUID();
    String refreshToken = TokenCodec.randomToken();
    Instant refreshExpiresAt = Instant.now().plus(properties.getRefreshTokenTtl());

    sessions.insert(
        account.id(),
        familyId,
        TokenCodec.sha256Hex(refreshToken),
        refreshExpiresAt,
        userAgent,
        ipAddress,
        account.countryCode());

    return assemble(account, familyId, refreshToken, refreshExpiresAt);
  }

  /**
   * Builds the response for an already-persisted refresh token.
   *
   * <p>Rotation inserts its own refresh row (it needs the row id to record {@code replaced_by}
   * before it can revoke the previous one), so it calls this rather than {@link #open} — calling
   * {@code open} there would insert a second live token in the same family, which is exactly the
   * state reuse detection exists to notice.
   */
  public IssuedSession assemble(
      UserRepository.Account account,
      UUID familyId,
      String refreshToken,
      Instant refreshExpiresAt) {
    List<String> roles = users.roleCodes(account.id());
    List<String> permissions = users.permissionCodes(account.id());

    TokenService.IssuedToken access =
        tokens.mintAccessToken(account.id(), account.countryCode(), roles, permissions, familyId);

    return new IssuedSession(
        account.id(),
        access.token(),
        refreshToken,
        access.expiresInSeconds(),
        refreshExpiresAt,
        familyId,
        roles,
        requiresMfaEnrollment(roles, account));
  }

  /**
   * True when the account holds a role that requires MFA but has not enrolled.
   *
   * <p>Returned as a flag rather than a refusal. Refusing to issue a session would leave the user
   * with no way to enrol, so the flow is: log in, be told enrolment is required, enrol. Privileged
   * actions are gated separately, so the window is visible rather than silently open.
   */
  public boolean requiresMfaEnrollment(List<String> roles, UserRepository.Account account) {
    if (account.mfaEnabled()) {
      return false;
    }
    return roles.stream().anyMatch(properties.getMfa().getMandatoryRoles()::contains);
  }

  /**
   * An access token and its refresh token.
   *
   * <p>{@code refreshToken} is the only time the raw value exists server-side. It is returned
   * exactly once, to the caller, and only its hash is stored.
   */
  public record IssuedSession(
      UUID userId,
      String accessToken,
      String refreshToken,
      long expiresInSeconds,
      Instant refreshExpiresAt,
      UUID sessionFamilyId,
      List<String> roles,
      boolean mfaEnrollmentRequired) {}
}
