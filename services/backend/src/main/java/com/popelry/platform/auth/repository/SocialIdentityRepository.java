package com.popelry.platform.auth.repository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/** Google / Apple identity links. The subject is the identity; the email is only a hint. */
@Repository
public class SocialIdentityRepository {

  private final JdbcTemplate jdbc;

  public SocialIdentityRepository(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  public Optional<IdentityRow> find(String provider, String subject) {
    return jdbc
        .query(
            "SELECT id, user_id, provider, subject, email, created_at, last_login_at"
                + " FROM social_identities WHERE provider = ? AND subject = ?",
            SocialIdentityRepository::map,
            provider,
            subject)
        .stream()
        .findFirst();
  }

  public List<IdentityRow> forUser(UUID userId) {
    return jdbc.query(
        "SELECT id, user_id, provider, subject, email, created_at, last_login_at"
            + " FROM social_identities WHERE user_id = ? ORDER BY created_at",
        SocialIdentityRepository::map,
        userId);
  }

  /** Idempotent on (provider, subject) so a retried first login cannot create two links. */
  public UUID link(UUID userId, String provider, String subject, String email) {
    UUID id = UUID.randomUUID();
    jdbc.update(
        "INSERT INTO social_identities (id, user_id, provider, subject, email)"
            + " VALUES (?, ?, ?, ?, ?::citext)"
            + " ON CONFLICT (provider, subject) DO NOTHING",
        id,
        userId,
        provider,
        subject,
        email);
    return id;
  }

  public void touchLastLogin(String provider, String subject) {
    jdbc.update(
        "UPDATE social_identities SET last_login_at = now() WHERE provider = ? AND subject = ?",
        provider,
        subject);
  }

  private static IdentityRow map(java.sql.ResultSet rs, int rowNum) throws java.sql.SQLException {
    return new IdentityRow(
        JdbcSupport.uuid(rs, "id"),
        JdbcSupport.uuid(rs, "user_id"),
        rs.getString("provider"),
        rs.getString("subject"),
        rs.getString("email"),
        JdbcSupport.instant(rs, "created_at"),
        JdbcSupport.instant(rs, "last_login_at"));
  }

  public record IdentityRow(
      UUID id,
      UUID userId,
      String provider,
      String subject,
      String email,
      Instant createdAt,
      Instant lastLoginAt) {}
}
