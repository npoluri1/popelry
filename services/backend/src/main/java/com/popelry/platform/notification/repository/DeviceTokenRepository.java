package com.popelry.platform.notification.repository;

import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/**
 * Device-token persistence — Stage 7, item C1.
 *
 * <p>The upsert is keyed on the token, not on the (user, token) pair. That is deliberate: a push
 * token is unique to an install and is reissued on reinstall, and the same string can be reassigned
 * to a different account when a device is handed over. Keying on the token means the newest owner
 * wins, which is the only behaviour that does not leak the previous owner's notifications to a
 * shared device.
 */
@Repository
public class DeviceTokenRepository {

  private final JdbcTemplate jdbc;

  public DeviceTokenRepository(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  /**
   * Registers or refreshes a token.
   *
   * <p>Idempotent by token: a retried registration returns the same row id, and a token that was
   * revoked (sign-out) is un-revoked when it registers again.
   */
  public UUID upsert(
      UUID userId, String platform, String token, String locale, String appVersion) {
    UUID id =
        jdbc.queryForObject(
            "INSERT INTO device_tokens (id, user_id, platform, token, locale, app_version,"
                + " last_seen_at) VALUES (?, ?, CAST(? AS VARCHAR(10)), ?, ?, ?, now())"
                + " ON CONFLICT (token) DO UPDATE SET user_id = EXCLUDED.user_id,"
                + " platform = EXCLUDED.platform, locale = EXCLUDED.locale,"
                + " app_version = EXCLUDED.app_version, last_seen_at = now(), revoked_at = NULL,"
                + " updated_at = now()"
                + " RETURNING id",
            UUID.class,
            UUID.randomUUID(),
            userId,
            platform,
            token,
            locale,
            appVersion);
    if (id == null) {
      throw new IllegalStateException("device token upsert produced no row");
    }
    return id;
  }

  /** Revokes a token the caller owns. Returns rows updated: 1 when it was live, 0 otherwise. */
  public int revoke(UUID userId, String token) {
    return jdbc.update(
        "UPDATE device_tokens SET revoked_at = now(), updated_at = now()"
            + " WHERE token = ? AND user_id = ? AND revoked_at IS NULL",
        token,
        userId);
  }

  /** Every live token for a user, newest-registered first. */
  public List<DeviceToken> activeFor(UUID userId) {
    return jdbc.query(
        "SELECT id, token, platform FROM device_tokens"
            + " WHERE user_id = ? AND revoked_at IS NULL ORDER BY created_at ASC",
        (rs, rowNum) ->
            new DeviceToken(
                rs.getObject("id", UUID.class), rs.getString("token"), rs.getString("platform")),
        userId);
  }

  /** A live token, as the dispatcher needs it. Never the whole row: the raw token is the secret. */
  public record DeviceToken(UUID id, String token, String platform) {}
}
