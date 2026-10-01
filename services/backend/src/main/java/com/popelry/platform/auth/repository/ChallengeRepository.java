package com.popelry.platform.auth.repository;

import static com.popelry.platform.auth.repository.JdbcSupport.instant;
import static com.popelry.platform.auth.repository.JdbcSupport.utc;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/** One-time codes, TOTP enrollment, and registered WebAuthn authenticators. */
@Repository
public class ChallengeRepository {

  private final JdbcTemplate jdbc;

  public ChallengeRepository(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  // ------------------------------------------------------------------ OTP

  /**
   * Supersedes any outstanding challenge for the same phone and purpose.
   *
   * <p>Without this, requesting a new code leaves the previous one valid, so an attacker gets as
   * many guesses as they can force the victim to request codes.
   */
  public int invalidateActiveOtps(String countryCode, String phone, String purpose) {
    return jdbc.update(
        "UPDATE otp_challenges SET consumed_at = now()"
            + " WHERE country_code = ? AND phone = ? AND purpose = ? AND consumed_at IS NULL",
        countryCode,
        phone,
        purpose);
  }

  public UUID insertOtp(
      String countryCode,
      String phone,
      String purpose,
      String codeHash,
      Instant expiresAt,
      int maxAttempts,
      String ipAddress) {
    UUID id = UUID.randomUUID();
    jdbc.update(
        "INSERT INTO otp_challenges"
            + " (id, country_code, phone, purpose, code_hash, expires_at, max_attempts, request_ip)"
            + " VALUES (?, ?, ?, ?, ?, ?, ?, ?::inet)",
        id,
        countryCode,
        phone,
        purpose,
        codeHash,
        utc(expiresAt),
        maxAttempts,
        ipAddress);
    return id;
  }

  public Optional<OtpRow> latestActiveOtp(String countryCode, String phone, String purpose) {
    return jdbc
        .query(
            "SELECT id, country_code, phone, purpose, code_hash, attempts, max_attempts, expires_at,"
                + " consumed_at"
                + " FROM otp_challenges"
                + " WHERE country_code = ? AND phone = ? AND purpose = ?"
                + "   AND consumed_at IS NULL AND expires_at > now()"
                + " ORDER BY created_at DESC LIMIT 1",
            (rs, rowNum) ->
                new OtpRow(
                    JdbcSupport.uuid(rs, "id"),
                    rs.getString("country_code"),
                    rs.getString("phone"),
                    rs.getString("purpose"),
                    rs.getString("code_hash"),
                    rs.getInt("attempts"),
                    rs.getInt("max_attempts"),
                    instant(rs, "expires_at")),
            countryCode,
            phone,
            purpose)
        .stream()
        .findFirst();
  }

  public int incrementOtpAttempts(UUID challengeId) {
    return jdbc.update(
        "UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = ?", challengeId);
  }

  public void consumeOtp(UUID challengeId) {
    jdbc.update("UPDATE otp_challenges SET consumed_at = now() WHERE id = ?", challengeId);
  }

  /** Counts requests in a window, for the per-phone hourly cap. */
  public int countOtpRequestsSince(String countryCode, String phone, Instant since) {
    Integer count =
        jdbc.queryForObject(
            "SELECT COUNT(*) FROM otp_challenges"
                + " WHERE country_code = ? AND phone = ? AND created_at >= ?",
            Integer.class,
            countryCode,
            phone,
            utc(since));
    return count == null ? 0 : count;
  }

  // ----------------------------------------------------------------- TOTP

  public Optional<TotpRow> findTotp(UUID userId) {
    return jdbc
        .query(
            "SELECT user_id, secret_encrypted, confirmed_at, last_used_step, created_at"
                + " FROM user_totp_credentials WHERE user_id = ?",
            (rs, rowNum) ->
                new TotpRow(
                    JdbcSupport.uuid(rs, "user_id"),
                    rs.getString("secret_encrypted"),
                    instant(rs, "confirmed_at"),
                    (Long) rs.getObject("last_used_step"),
                    instant(rs, "created_at")),
            userId)
        .stream()
        .findFirst();
  }

  /** Re-enrolling replaces the secret and forces confirmation again. */
  public void upsertTotp(UUID userId, String encryptedSecret) {
    jdbc.update(
        "INSERT INTO user_totp_credentials (user_id, secret_encrypted)"
            + " VALUES (?, ?)"
            + " ON CONFLICT (user_id) DO UPDATE SET"
            + "   secret_encrypted = EXCLUDED.secret_encrypted,"
            + "   confirmed_at = NULL,"
            + "   last_used_step = NULL,"
            + "   created_at = now()",
        userId,
        encryptedSecret);
  }

  public void confirmTotp(UUID userId) {
    jdbc.update("UPDATE user_totp_credentials SET confirmed_at = now() WHERE user_id = ?", userId);
  }

  public void updateTotpStep(UUID userId, long step) {
    jdbc.update(
        "UPDATE user_totp_credentials SET last_used_step = ? WHERE user_id = ?", step, userId);
  }

  // -------------------------------------------------------------- WebAuthn

  public UUID insertWebAuthnChallenge(
      UUID userId, String challenge, String kind, Instant expiresAt) {
    UUID id = UUID.randomUUID();
    jdbc.update(
        "INSERT INTO webauthn_challenges (id, user_id, challenge, kind, expires_at)"
            + " VALUES (?, ?, ?, ?, ?)",
        id,
        userId,
        challenge,
        kind,
        utc(expiresAt));
    return id;
  }

  public Optional<WebAuthnChallengeRow> latestActiveChallenge(UUID userId, String kind) {
    return jdbc
        .query(
            "SELECT id, user_id, challenge, kind, expires_at FROM webauthn_challenges"
                + " WHERE user_id = ? AND kind = ? AND consumed_at IS NULL AND expires_at > now()"
                + " ORDER BY created_at DESC LIMIT 1",
            (rs, rowNum) ->
                new WebAuthnChallengeRow(
                    JdbcSupport.uuid(rs, "id"),
                    JdbcSupport.uuid(rs, "user_id"),
                    rs.getString("challenge"),
                    rs.getString("kind"),
                    instant(rs, "expires_at")),
            userId,
            kind)
        .stream()
        .findFirst();
  }

  public void consumeWebAuthnChallenge(UUID challengeId) {
    jdbc.update("UPDATE webauthn_challenges SET consumed_at = now() WHERE id = ?", challengeId);
  }

  public List<WebAuthnRow> webAuthnCredentials(UUID userId) {
    return jdbc.query(
        "SELECT id, user_id, credential_id, public_key_cose, sign_count, transports, name,"
            + " created_at, last_used_at"
            + " FROM webauthn_credentials WHERE user_id = ? ORDER BY created_at",
        ChallengeRepository::mapWebAuthn,
        userId);
  }

  public Optional<WebAuthnRow> findWebAuthnByCredentialId(String credentialId) {
    return jdbc
        .query(
            "SELECT id, user_id, credential_id, public_key_cose, sign_count, transports, name,"
                + " created_at, last_used_at"
                + " FROM webauthn_credentials WHERE credential_id = ?",
            ChallengeRepository::mapWebAuthn,
            credentialId)
        .stream()
        .findFirst();
  }

  public UUID insertWebAuthnCredential(
      UUID userId,
      String credentialId,
      byte[] publicKeyCose,
      long signCount,
      List<String> transports,
      String name) {
    UUID id = UUID.randomUUID();
    jdbc.update(
        "INSERT INTO webauthn_credentials"
            + " (id, user_id, credential_id, public_key_cose, sign_count, transports, name)"
            + " VALUES (?, ?, ?, ?, ?, ?::text[], ?)",
        id,
        userId,
        credentialId,
        publicKeyCose,
        signCount,
        transports.toArray(String[]::new),
        name);
    return id;
  }

  public void updateWebAuthnSignCount(String credentialId, long signCount) {
    jdbc.update(
        "UPDATE webauthn_credentials SET sign_count = ?, last_used_at = now()"
            + " WHERE credential_id = ?",
        signCount,
        credentialId);
  }

  private static WebAuthnRow mapWebAuthn(java.sql.ResultSet rs, int rowNum)
      throws java.sql.SQLException {
    java.sql.Array transports = rs.getArray("transports");
    return new WebAuthnRow(
        JdbcSupport.uuid(rs, "id"),
        JdbcSupport.uuid(rs, "user_id"),
        rs.getString("credential_id"),
        rs.getBytes("public_key_cose"),
        rs.getLong("sign_count"),
        transports == null ? List.of() : List.of((String[]) transports.getArray()),
        rs.getString("name"),
        instant(rs, "created_at"),
        instant(rs, "last_used_at"));
  }

  // ----------------------------------------------------------------- rows

  public record OtpRow(
      UUID id,
      String countryCode,
      String phone,
      String purpose,
      String codeHash,
      int attempts,
      int maxAttempts,
      Instant expiresAt) {}

  public record TotpRow(
      UUID userId,
      String secretEncrypted,
      Instant confirmedAt,
      Long lastUsedStep,
      Instant createdAt) {
    public boolean confirmed() {
      return confirmedAt != null;
    }
  }

  public record WebAuthnChallengeRow(
      UUID id, UUID userId, String challenge, String kind, Instant expiresAt) {}

  public record WebAuthnRow(
      UUID id,
      UUID userId,
      String credentialId,
      byte[] publicKeyCose,
      long signCount,
      List<String> transports,
      String name,
      Instant createdAt,
      Instant lastUsedAt) {}
}
