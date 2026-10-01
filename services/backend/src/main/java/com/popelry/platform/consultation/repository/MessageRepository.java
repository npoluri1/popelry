package com.popelry.platform.consultation.repository;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

/**
 * Message persistence — Stage 6.
 *
 * <p>{@code messages.sequence_no} is a `BIGSERIAL` shared across consultations in V1, so sequence
 * numbers are globally increasing, not per-conversation dense. Replay therefore orders and filters
 * by {@code sequence_no} rather than assuming 1..N per room: the client sends the last sequence it
 * saw, and everything after it comes back in order. That is the reconnect contract.
 */
@Repository
public class MessageRepository {

  private static final String SELECT =
      "SELECT m.id, m.consultation_id, m.sender_id, m.message_type, m.body, m.sequence_no,"
          + " m.created_at FROM messages m";

  private final JdbcTemplate jdbc;

  public MessageRepository(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  public Optional<ConsultationAccess> consultation(UUID bookingId) {
    return jdbc
        .query(
            "SELECT c.id AS consultation_id, c.booking_id, b.customer_id, e.user_id AS"
                + " expert_user_id FROM consultations c JOIN bookings b ON b.id = c.booking_id"
                + " JOIN experts e ON e.id = b.expert_id WHERE c.booking_id = ?",
            (rs, rowNum) ->
                new ConsultationAccess(
                    uuid(rs, "consultation_id"),
                    uuid(rs, "booking_id"),
                    uuid(rs, "customer_id"),
                    uuid(rs, "expert_user_id")),
            bookingId)
        .stream()
        .findFirst();
  }

  public UUID insert(UUID consultationId, UUID senderId, String messageType, String body) {
    UUID id = UUID.randomUUID();
    jdbc.update(
        "INSERT INTO messages (id, consultation_id, sender_id, message_type, body)"
            + " VALUES (?, ?, ?, CAST(? AS VARCHAR(20)), ?)",
        id,
        consultationId,
        senderId,
        messageType,
        body);
    return id;
  }

  /**
   * Inserts a message and returns the stored row, sequence number and all.
   *
   * <p>The realtime gateway needs the database's own {@code sequence_no} in the same round trip it
   * writes the message, rather than inserting and then querying for the highest sequence — which
   * would be a different row the moment two senders interleave. {@code RETURNING} makes the
   * assignment atomic.
   */
  public MessageRow insertReturning(
      UUID consultationId, UUID senderId, String messageType, String body) {
    MessageRow row =
        jdbc.queryForObject(
            "INSERT INTO messages (id, consultation_id, sender_id, message_type, body)"
                + " VALUES (?, ?, ?, CAST(? AS VARCHAR(20)), ?)"
                + " RETURNING id, consultation_id, sender_id, message_type, body, sequence_no,"
                + " created_at",
            MAPPER,
            UUID.randomUUID(),
            consultationId,
            senderId,
            messageType,
            body);
    if (row == null) {
      throw new IllegalStateException("INSERT ... RETURNING produced no row");
    }
    return row;
  }

  /** Highest sequence number already persisted for a consultation, 0 when none. */
  public long currentSeq(UUID consultationId) {
    Long value =
        jdbc.queryForObject(
            "SELECT COALESCE(MAX(sequence_no), 0) FROM messages WHERE consultation_id = ?",
            Long.class,
            consultationId);
    return value == null ? 0L : value;
  }

  /** Messages after the client's last-seen sequence, oldest first. */
  public List<MessageRow> after(UUID consultationId, long afterSequence, int limit) {
    return jdbc.query(
        SELECT
            + " WHERE m.consultation_id = ? AND m.sequence_no > ?"
            + " ORDER BY m.sequence_no ASC LIMIT ?",
        MAPPER,
        consultationId,
        afterSequence,
        Math.max(1, Math.min(limit, 200)));
  }

  public List<MessageRow> recent(UUID consultationId, int limit) {
    // The newest `limit` rows, returned oldest first, so the payload matches the replay shape: a
    // client that renders `data` in order and remembers the last sequence it saw works identically
    // against both the initial load and a reconnect. Reversing in the client instead would make
    // every consumer of this endpoint own the same inversion — and miss it.
    List<MessageRow> newestFirst =
        jdbc.query(
            SELECT + " WHERE m.consultation_id = ? ORDER BY m.sequence_no DESC LIMIT ?",
            MAPPER,
            consultationId,
            Math.max(1, Math.min(limit, 200)));
    java.util.Collections.reverse(newestFirst);
    return newestFirst;
  }

  // ------------------------------------------------------------------ mapping

  private static final RowMapper<MessageRow> MAPPER = MessageRepository::map;

  private static MessageRow map(ResultSet rs, int rowNum) throws SQLException {
    return new MessageRow(
        uuid(rs, "id"),
        uuid(rs, "consultation_id"),
        uuid(rs, "sender_id"),
        rs.getString("message_type"),
        rs.getString("body"),
        rs.getLong("sequence_no"),
        instant(rs, "created_at"));
  }

  private static Instant instant(ResultSet rs, String column) throws SQLException {
    java.sql.Timestamp value = rs.getTimestamp(column);
    return value == null ? null : value.toInstant();
  }

  private static UUID uuid(ResultSet rs, String column) throws SQLException {
    Object value = rs.getObject(column);
    if (value == null) {
      return null;
    }
    return value instanceof UUID id ? id : UUID.fromString(value.toString());
  }

  public record ConsultationAccess(
      UUID consultationId, UUID bookingId, UUID customerId, UUID expertUserId) {

    public boolean involves(UUID userId) {
      return userId != null && (userId.equals(customerId) || userId.equals(expertUserId));
    }
  }

  public record MessageRow(
      UUID id,
      UUID consultationId,
      UUID senderId,
      String messageType,
      String body,
      long sequenceNo,
      Instant createdAt) {}
}
