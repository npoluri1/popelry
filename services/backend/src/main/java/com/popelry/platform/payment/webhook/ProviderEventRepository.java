package com.popelry.platform.payment.webhook;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

/**
 * Persistence for the provider webhook journal ({@code provider_events}, V10).
 *
 * <p>The dedup is the database, not a read-then-insert: {@code provider_event_id} is UNIQUE and a
 * concurrent retry that loses the race catches {@link DuplicateKeyException} and reads back the
 * original row — the same compare-and-set philosophy as {@code markCaptured}.
 */
@Repository
public class ProviderEventRepository {

  private static final String SELECT =
      "SELECT id, provider, provider_event_id, event_type, payload, status, receive_count,"
          + " created_at, processed_at FROM provider_events";

  private final JdbcTemplate jdbc;

  public ProviderEventRepository(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  /**
   * Records a delivery. Returns the existing row when this event was seen before — the retried
   * delivery must be answered, never processed twice.
   */
  public ProviderEventRow record(
      String provider, String providerEventId, String eventType, String payload) {
    try {
      UUID id = UUID.randomUUID();
      jdbc.update(
          "INSERT INTO provider_events (id, provider, provider_event_id, event_type, payload,"
              + " status, receive_count) VALUES (?, ?, ?, ?, ?, 'RECEIVED', 1)",
          id,
          provider,
          providerEventId,
          eventType,
          payload);
      return new ProviderEventRow(
          id, provider, providerEventId, eventType, payload, "RECEIVED", 1, Instant.now(), null);
    } catch (DuplicateKeyException alreadySeen) {
      ProviderEventRow existing = byProviderEventId(providerEventId).orElseThrow(() -> alreadySeen);
      jdbc.update(
          "UPDATE provider_events SET receive_count = receive_count + 1 WHERE id = ?",
          existing.id());
      return new ProviderEventRow(
          existing.id(),
          existing.provider(),
          existing.providerEventId(),
          existing.eventType(),
          existing.payload(),
          existing.status(),
          existing.receiveCount() + 1,
          existing.createdAt(),
          existing.processedAt());
    }
  }

  public Optional<ProviderEventRow> byId(UUID id) {
    return jdbc.query(SELECT + " WHERE id = ?", MAPPER, id).stream().findFirst();
  }

  public Optional<ProviderEventRow> byProviderEventId(String providerEventId) {
    return jdbc.query(SELECT + " WHERE provider_event_id = ?", MAPPER, providerEventId).stream()
        .findFirst();
  }

  /**
   * The dead-letter queue: the events an operator has to look at, oldest first so the oldest
   * failure is the first one they meet.
   */
  public List<ProviderEventRow> deadLettered(int limit) {
    return jdbc.query(
        SELECT + " WHERE status IN ('DEAD_LETTERED','FAILED') ORDER BY created_at ASC LIMIT ?",
        MAPPER,
        Math.max(1, Math.min(limit, 200)));
  }

  /** Marks an event applied. Called inside the same transaction as the capture itself. */
  public void markProcessed(UUID id) {
    jdbc.update(
        "UPDATE provider_events SET status = 'PROCESSED', processed_at = now() WHERE id = ?", id);
  }

  /** Marks an event as authentic but not applicable (unknown payment, wrong state). */
  public void markFailed(UUID id) {
    jdbc.update(
        "UPDATE provider_events SET status = 'FAILED', processed_at = now() WHERE id = ?", id);
  }

  /** Marks an event that was never actionable (unverifiable, malformed). DLQ territory. */
  public void markDeadLettered(UUID id) {
    jdbc.update(
        "UPDATE provider_events SET status = 'DEAD_LETTERED', processed_at = now() WHERE id = ?",
        id);
  }

  private static final RowMapper<ProviderEventRow> MAPPER = ProviderEventRepository::map;

  private static ProviderEventRow map(java.sql.ResultSet rs, int rowNum)
      throws java.sql.SQLException {
    return new ProviderEventRow(
        rs.getObject("id", UUID.class),
        rs.getString("provider"),
        rs.getString("provider_event_id"),
        rs.getString("event_type"),
        rs.getString("payload"),
        rs.getString("status"),
        rs.getInt("receive_count"),
        rs.getTimestamp("created_at").toInstant(),
        Optional.ofNullable(rs.getTimestamp("processed_at"))
            .map(java.sql.Timestamp::toInstant)
            .orElse(null));
  }

  public record ProviderEventRow(
      UUID id,
      String provider,
      String providerEventId,
      String eventType,
      String payload,
      String status,
      int receiveCount,
      Instant createdAt,
      Instant processedAt) {}
}
