package com.popelry.platform.notification.repository;

import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/**
 * The notification outbox — Stage 7.
 *
 * <p>{@code notifications} is a template-driven log: one row per (channel, template) that was
 * enqueued, with a status the dispatcher advances. Recording before sending is on purpose — a send
 * that succeeds but is not recorded cannot be reconciled with a delivery receipt, and a send that
 * fails is a row a support agent can read instead of a log line nobody kept.
 */
@Repository
public class NotificationRepository {

  private final JdbcTemplate jdbc;

  public NotificationRepository(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  /** Enqueues a notification in {@code PENDING}; the dispatcher advances its status. */
  public UUID insert(UUID userId, String channel, String templateCode, String payloadJson) {
    UUID id = UUID.randomUUID();
    jdbc.update(
        "INSERT INTO notifications (id, user_id, channel, template_code, payload)"
            + " VALUES (?, ?, CAST(? AS VARCHAR(20)), ?, CAST(? AS jsonb))",
        id,
        userId,
        channel,
        templateCode,
        payloadJson);
    return id;
  }

  public int markSent(UUID id) {
    return jdbc.update(
        "UPDATE notifications SET status = 'SENT', sent_at = now()"
            + " WHERE id = ? AND status = 'PENDING'",
        id);
  }

  public int markFailed(UUID id) {
    return jdbc.update(
        "UPDATE notifications SET status = 'FAILED' WHERE id = ? AND status = 'PENDING'", id);
  }
}
