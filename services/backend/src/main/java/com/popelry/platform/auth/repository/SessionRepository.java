package com.popelry.platform.auth.repository;

import static com.popelry.platform.auth.repository.JdbcSupport.instant;
import static com.popelry.platform.auth.repository.JdbcSupport.utc;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/**
 * Refresh-token families and the login-attempt audit trail.
 *
 * <p>Every token in a chain shares a {@code family_id}. Rotation revokes the presented token and
 * issues a new one in the same family; presenting a token that is already revoked means the token
 * was captured, so the whole family is revoked rather than just that row. Without the family, reuse
 * detection revokes a token the attacker has already replaced and the attacker keeps the live one.
 */
@Repository
public class SessionRepository {

  private final JdbcTemplate jdbc;

  public SessionRepository(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  public UUID insert(
      UUID userId,
      UUID familyId,
      String tokenHash,
      Instant expiresAt,
      String userAgent,
      String ipAddress,
      String countryCode) {
    UUID id = UUID.randomUUID();
    jdbc.update(
        "INSERT INTO refresh_tokens (id, user_id, family_id, token_hash, expires_at, user_agent,"
            + " ip_address, country_code)"
            + " VALUES (?, ?, ?, ?, ?, ?, ?::inet, ?::char(2))",
        id,
        userId,
        familyId,
        tokenHash,
        utc(expiresAt),
        userAgent,
        ipAddress,
        countryCode);
    return id;
  }

  public Optional<RefreshRow> findByHash(String tokenHash) {
    return jdbc
        .query(
            "SELECT id, user_id, family_id, token_hash, expires_at, revoked_at, revoked_reason"
                + " FROM refresh_tokens WHERE token_hash = ?",
            (rs, rowNum) ->
                new RefreshRow(
                    JdbcSupport.uuid(rs, "id"),
                    JdbcSupport.uuid(rs, "user_id"),
                    JdbcSupport.uuid(rs, "family_id"),
                    rs.getString("token_hash"),
                    instant(rs, "expires_at"),
                    instant(rs, "revoked_at"),
                    rs.getString("revoked_reason")),
            tokenHash)
        .stream()
        .findFirst();
  }

  /** Only revokes if still active, so a rotation cannot overwrite an earlier revocation reason. */
  public int revoke(UUID tokenId, String reason, UUID replacedBy) {
    return jdbc.update(
        "UPDATE refresh_tokens SET revoked_at = now(), revoked_reason = ?, replaced_by = ?"
            + " WHERE id = ? AND revoked_at IS NULL",
        reason,
        replacedBy,
        tokenId);
  }

  public int revokeFamily(UUID familyId, String reason) {
    return jdbc.update(
        "UPDATE refresh_tokens SET revoked_at = now(), revoked_reason = ?"
            + " WHERE family_id = ? AND revoked_at IS NULL",
        reason,
        familyId);
  }

  public int revokeAllForUser(UUID userId, String reason) {
    return jdbc.update(
        "UPDATE refresh_tokens SET revoked_at = now(), revoked_reason = ?"
            + " WHERE user_id = ? AND revoked_at IS NULL",
        reason,
        userId);
  }

  /** One entry per live session. A family is the unit a user recognises and can revoke. */
  public List<SessionRow> activeSessions(UUID userId) {
    return jdbc.query(
        "SELECT DISTINCT ON (family_id) family_id, id, issued_at, expires_at, user_agent,"
            + " ip_address::text AS ip_address, country_code"
            + " FROM refresh_tokens"
            + " WHERE user_id = ? AND revoked_at IS NULL AND expires_at > now()"
            + " ORDER BY family_id, issued_at DESC",
        (rs, rowNum) ->
            new SessionRow(
                JdbcSupport.uuid(rs, "family_id"),
                JdbcSupport.uuid(rs, "id"),
                instant(rs, "issued_at"),
                instant(rs, "expires_at"),
                rs.getString("user_agent"),
                rs.getString("ip_address"),
                rs.getString("country_code")),
        userId);
  }

  public Optional<SessionRow> findActiveSession(UUID userId, UUID familyId) {
    return activeSessions(userId).stream()
        .filter(session -> session.familyId().equals(familyId))
        .findFirst();
  }

  public void recordLoginAttempt(
      String identifierHash,
      String countryCode,
      boolean successful,
      String failureReason,
      String ipAddress) {
    jdbc.update(
        "INSERT INTO login_attempts"
            + " (identifier_hash, country_code, successful, failure_reason, ip_address)"
            + " VALUES (?, ?::char(2), ?, ?, ?::inet)",
        identifierHash,
        countryCode,
        successful,
        failureReason,
        ipAddress);
  }

  /** A stored refresh token. {@code tokenHash} is never the token itself. */
  public record RefreshRow(
      UUID id,
      UUID userId,
      UUID familyId,
      String tokenHash,
      Instant expiresAt,
      Instant revokedAt,
      String revokedReason) {

    public boolean active(Instant now) {
      return revokedAt == null && expiresAt.isAfter(now);
    }
  }

  /** A live session, as listed by {@code GET /v1/auth/sessions}. */
  public record SessionRow(
      UUID familyId,
      UUID tokenId,
      Instant issuedAt,
      Instant expiresAt,
      String userAgent,
      String ipAddress,
      String countryCode) {}
}
