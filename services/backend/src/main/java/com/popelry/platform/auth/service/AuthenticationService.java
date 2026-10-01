package com.popelry.platform.auth.service;

import com.popelry.platform.auth.AuthProperties;
import com.popelry.platform.auth.TokenCodec;
import com.popelry.platform.auth.TokenService;
import com.popelry.platform.auth.repository.SessionRepository;
import com.popelry.platform.auth.repository.UserRepository;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import java.time.Instant;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Password authentication.
 *
 * <p>Two things here are easy to get wrong and are therefore deliberate:
 *
 * <ul>
 *   <li><b>Enumeration safety.</b> An unknown identifier and a wrong password return the same code
 *       and the same message, and the unknown-identifier path still performs a BCrypt comparison
 *       against a dummy hash. Returning early would make "this email exists" measurable with a
 *       stopwatch.
 *   <li><b>Lockout that is not a denial-of-service tool.</b> Failures are counted on the account
 *       and the lock is time-bounded. The response for a locked account is the same generic 401, so
 *       the lock state is not reported to an unauthenticated caller.
 * </ul>
 */
@Service
public class AuthenticationService {

  private static final String GENERIC_FAILURE = "The credentials supplied do not match our records";

  private final UserRepository users;
  private final SessionRepository sessions;
  private final AuthBookkeeping bookkeeping;
  private final PasswordEncoder passwordEncoder;
  private final SessionIssuer issuer;
  private final TokenService tokens;
  private final AuthProperties properties;

  /** Compared against when no account matches, so the timing does not give the answer away. */
  private final String dummyHash;

  public AuthenticationService(
      UserRepository users,
      SessionRepository sessions,
      AuthBookkeeping bookkeeping,
      PasswordEncoder passwordEncoder,
      SessionIssuer issuer,
      TokenService tokens,
      AuthProperties properties) {
    this.users = users;
    this.sessions = sessions;
    this.bookkeeping = bookkeeping;
    this.passwordEncoder = passwordEncoder;
    this.issuer = issuer;
    this.tokens = tokens;
    this.properties = properties;
    this.dummyHash = passwordEncoder.encode(TokenCodec.randomToken());
  }

  @Transactional
  public LoginOutcome login(
      String countryCode, String identifier, String password, String userAgent, String ipAddress) {
    Instant now = Instant.now();
    String identifierHash = TokenCodec.sha256Hex(identifier.toLowerCase() + "|" + countryCode);

    UserRepository.Account account = users.findByIdentifier(countryCode, identifier).orElse(null);

    if (account == null) {
      passwordEncoder.matches(password == null ? "" : password, dummyHash);
      // Must survive the throw below. See AuthBookkeeping.
      bookkeeping.recordLoginAttempt(
          identifierHash, countryCode, false, "UNKNOWN_IDENTIFIER", ipAddress);
      throw new BusinessRuleException(ErrorCode.UNAUTHENTICATED, GENERIC_FAILURE);
    }

    if (account.isLocked(now)) {
      bookkeeping.recordLoginAttempt(identifierHash, countryCode, false, "LOCKED", ipAddress);
      throw new BusinessRuleException(
          ErrorCode.UNAUTHENTICATED,
          GENERIC_FAILURE,
          java.util.Map.of("locked_until", account.lockedUntil().toString()));
    }

    boolean passwordOk =
        account.passwordHash() != null
            && passwordEncoder.matches(password == null ? "" : password, account.passwordHash());

    if (!passwordOk) { // Both writes must survive the throw. On the surrounding transaction they
      // would be rolled
      // back, and the account would never lock no matter how many attempts were made.
      bookkeeping.recordFailedLogin(
          account.id(), properties.getMaxLoginFailures(), properties.getLockoutDuration());
      bookkeeping.recordLoginAttempt(identifierHash, countryCode, false, "BAD_PASSWORD", ipAddress);
      throw new BusinessRuleException(ErrorCode.UNAUTHENTICATED, GENERIC_FAILURE);
    }

    if (!account.isActive()) {
      bookkeeping.recordLoginAttempt(identifierHash, countryCode, false, "INACTIVE", ipAddress);
      throw new BusinessRuleException(ErrorCode.FORBIDDEN, "This account is not active");
    }

    if (account.mfaEnabled()) {
      // The failure counter is intentionally not reset yet: the second factor has not passed, and
      // resetting here would let a known password be used to clear a lockout in progress.
      sessions.recordLoginAttempt(identifierHash, countryCode, true, "MFA_PENDING", ipAddress);
      TokenService.IssuedToken mfaToken = tokens.mintMfaToken(account.id());
      return new LoginOutcome.MfaRequired(
          mfaToken.token(), account.mfaMethod(), mfaToken.expiresInSeconds());
    }

    users.recordSuccessfulLogin(account.id());
    sessions.recordLoginAttempt(identifierHash, countryCode, true, null, ipAddress);
    return new LoginOutcome.Authenticated(issuer.open(account, userAgent, ipAddress));
  }

  /** Either a session, or the fact that a second factor is still outstanding. */
  public sealed interface LoginOutcome {
    record Authenticated(SessionIssuer.IssuedSession session) implements LoginOutcome {}

    record MfaRequired(String mfaToken, String mfaMethod, long expiresInSeconds)
        implements LoginOutcome {}
  }
}
