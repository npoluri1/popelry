package com.popelry.platform.auth.service;

import com.popelry.platform.auth.AuthProperties;
import com.popelry.platform.auth.TokenCodec;
import com.popelry.platform.auth.repository.SessionRepository;
import com.popelry.platform.auth.repository.UserRepository;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Refresh-token rotation and reuse detection.
 *
 * <p>Two properties are being defended, and they pull in opposite directions:
 *
 * <ul>
 *   <li>a stolen refresh token must be useless once the legitimate client refreshes, and
 *   <li>the theft must be detectable, which only happens if the stolen token is presented and the
 *       server notices it was already used.
 * </ul>
 *
 * <p>So a used token is not deleted. It is marked rotated and kept, because the second presentation
 * is the signal. At that point the whole family is revoked, which logs out both the attacker and
 * the victim — the correct outcome, since the server cannot tell which of them is which.
 *
 * <p><b>Revocation goes through {@link AuthBookkeeping}.</b> This method throws immediately after
 * revoking, and a thrown runtime exception rolls back the surrounding transaction. Writing the
 * revocation on this method's own transaction would mean the family is never actually revoked —
 * reuse is detected and then quietly undone, which is worse than not detecting it.
 */
@Service
public class RefreshTokenService {

  private static final Logger log = LoggerFactory.getLogger(RefreshTokenService.class);

  private final SessionRepository sessions;
  private final UserRepository users;
  private final SessionIssuer issuer;
  private final AuthBookkeeping bookkeeping;
  private final AuthProperties properties;

  public RefreshTokenService(
      SessionRepository sessions,
      UserRepository users,
      SessionIssuer issuer,
      AuthBookkeeping bookkeeping,
      AuthProperties properties) {
    this.sessions = sessions;
    this.users = users;
    this.issuer = issuer;
    this.bookkeeping = bookkeeping;
    this.properties = properties;
  }

  @Transactional
  public SessionIssuer.IssuedSession rotate(
      String presentedToken, String userAgent, String ipAddress) {
    Instant now = Instant.now();

    SessionRepository.RefreshRow row =
        sessions
            .findByHash(TokenCodec.sha256Hex(presentedToken))
            .orElseThrow(
                () ->
                    new BusinessRuleException(
                        ErrorCode.UNAUTHENTICATED, "Refresh token is not recognised"));

    if (row.revokedAt() != null) {
      // The token was already rotated or revoked. Somebody is replaying it.
      int revoked = bookkeeping.revokeFamily(row.familyId(), "REUSE_DETECTED");
      log.warn(
          "Refresh token reuse detected: user={} family={} revokedTokens={}",
          row.userId(),
          row.familyId(),
          revoked);
      throw new BusinessRuleException(
          ErrorCode.REFRESH_TOKEN_REUSE,
          "This refresh token was already used. All sessions for this device have been revoked.",
          Map.of("family_id", row.familyId().toString()));
    }

    if (!row.expiresAt().isAfter(now)) {
      bookkeeping.revokeToken(row.id(), "ADMIN_REVOKE");
      throw new BusinessRuleException(ErrorCode.TOKEN_EXPIRED, "Refresh token has expired");
    }

    UserRepository.Account account =
        users
            .findById(row.userId())
            .orElseThrow(
                () ->
                    new BusinessRuleException(
                        ErrorCode.UNAUTHENTICATED, "Account no longer exists"));

    if (!account.isActive()) {
      bookkeeping.revokeFamily(row.familyId(), "ADMIN_REVOKE");
      throw new BusinessRuleException(ErrorCode.FORBIDDEN, "Account is not active");
    }

    String newToken = TokenCodec.randomToken();
    Instant newExpiry = now.plus(properties.getRefreshTokenTtl());
    UUID newRowId =
        sessions.insert(
            account.id(),
            row.familyId(),
            TokenCodec.sha256Hex(newToken),
            newExpiry,
            userAgent,
            ipAddress,
            account.countryCode());

    // Conditional: only the request that actually revokes the presented row may rotate. A
    // concurrent duplicate loses here and is treated exactly like reuse, because from the server's
    // point of view it is indistinguishable from an attacker racing the real client.
    int revoked = sessions.revoke(row.id(), "ROTATED", newRowId);
    if (revoked == 0) {
      bookkeeping.revokeToken(newRowId, "REUSE_DETECTED");
      bookkeeping.revokeFamily(row.familyId(), "REUSE_DETECTED");
      throw new BusinessRuleException(
          ErrorCode.REFRESH_TOKEN_REUSE,
          "This refresh token was already used. All sessions for this device have been revoked.");
    }

    return issuer.assemble(account, row.familyId(), newToken, newExpiry);
  }

  /** Ends one session. Ownership is checked, so a user cannot revoke another user's family. */
  @Transactional
  public void revokeSession(UUID userId, UUID familyId) {
    sessions
        .findActiveSession(userId, familyId)
        .orElseThrow(
            () -> new BusinessRuleException(ErrorCode.RESOURCE_NOT_IN_SCOPE, "No such session"));
    sessions.revokeFamily(familyId, "LOGOUT");
  }

  @Transactional
  public void revokeCurrentFamily(UUID familyId) {
    sessions.revokeFamily(familyId, "LOGOUT");
  }

  /** Used when a password changes or an account is compromised. */
  @Transactional
  public int revokeAllForUser(UUID userId, String reason) {
    return sessions.revokeAllForUser(userId, reason);
  }
}
