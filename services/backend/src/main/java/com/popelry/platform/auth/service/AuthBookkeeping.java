package com.popelry.platform.auth.service;

import com.popelry.platform.auth.repository.ChallengeRepository;
import com.popelry.platform.auth.repository.SessionRepository;
import com.popelry.platform.auth.repository.UserRepository;
import java.time.Duration;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Security bookkeeping that must survive the failure that triggered it.
 *
 * <p>This exists because of a bug that is invisible in code review and obvious in production: a
 * service method that increments a failure counter and then throws is {@code @Transactional}, and a
 * runtime exception rolls the transaction back. The counter never moves. The consequences are not
 * cosmetic:
 *
 * <ul>
 *   <li>account lockout never engages, because every failed password attempt is undone, turning a
 *       five-try limit into unlimited tries;
 *   <li>OTP attempt limits never engage, so the million-value code space is fully searchable;
 *   <li>refresh-token reuse detection revokes the family and then rolls that revocation back, which
 *       is the one case where the failure is a security hole rather than a missing control.
 * </ul>
 *
 * <p>{@code REQUIRES_NEW} suspends the caller's transaction for the duration of the write, so it
 * commits independently. Every method here is therefore safe to call immediately before throwing.
 */
@Service
public class AuthBookkeeping {

  private final UserRepository users;
  private final SessionRepository sessions;
  private final ChallengeRepository challenges;

  public AuthBookkeeping(
      UserRepository users, SessionRepository sessions, ChallengeRepository challenges) {
    this.users = users;
    this.sessions = sessions;
    this.challenges = challenges;
  }

  @Transactional(propagation = Propagation.REQUIRES_NEW)
  public void recordFailedLogin(UUID userId, int maxFailures, Duration lockDuration) {
    users.recordFailedLogin(userId, maxFailures, lockDuration);
  }

  @Transactional(propagation = Propagation.REQUIRES_NEW)
  public void recordLoginAttempt(
      String identifierHash,
      String countryCode,
      boolean successful,
      String failureReason,
      String ipAddress) {
    sessions.recordLoginAttempt(identifierHash, countryCode, successful, failureReason, ipAddress);
  }

  @Transactional(propagation = Propagation.REQUIRES_NEW)
  public int incrementOtpAttempts(UUID challengeId) {
    return challenges.incrementOtpAttempts(challengeId);
  }

  @Transactional(propagation = Propagation.REQUIRES_NEW)
  public void consumeOtp(UUID challengeId) {
    challenges.consumeOtp(challengeId);
  }

  @Transactional(propagation = Propagation.REQUIRES_NEW)
  public int revokeFamily(UUID familyId, String reason) {
    return sessions.revokeFamily(familyId, reason);
  }

  @Transactional(propagation = Propagation.REQUIRES_NEW)
  public int revokeToken(UUID tokenId, String reason) {
    return sessions.revoke(tokenId, reason, null);
  }

  @Transactional(propagation = Propagation.REQUIRES_NEW)
  public int revokeAllForUser(UUID userId, String reason) {
    return sessions.revokeAllForUser(userId, reason);
  }
}
