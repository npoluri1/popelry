package com.popelry.platform.call.repository;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

/**
 * Call-session persistence — Stage 7, item C3.
 *
 * <p>A {@code calls} row is a session: it is opened with {@code started_at_server} when a call
 * begins and closed with {@code ended_at_server} when it ends. Those two server timestamps are the
 * only ones that matter — the same rule {@link
 * com.popelry.platform.consultation.service.ConsultationMeter} applies to the consultation. The
 * call exists so the metering has something to bracket, not to introduce a second source of time.
 *
 * <p>Participant identity is resolved by joining through the consultation to the booking and the
 * expert, so an endpoint never has to trust a user id from a request to decide who may join a call.
 */
@Repository
public class CallRepository {

  private final JdbcTemplate jdbc;

  public CallRepository(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  /**
   * Booking context for starting a call; {@code consultationId} is null before the consultation.
   */
  public Optional<CallContext> contextForBooking(UUID bookingId) {
    return jdbc
        .query(
            "SELECT b.id AS booking_id, b.state AS booking_state, b.customer_id,"
                + " e.user_id AS expert_user_id, c.id AS consultation_id,"
                + " c.started_at_server, c.ended_at_server, c.metered_seconds"
                + " FROM bookings b JOIN experts e ON e.id = b.expert_id"
                + " LEFT JOIN consultations c ON c.booking_id = b.id"
                + " WHERE b.id = ?",
            (rs, rowNum) ->
                new CallContext(
                    uuid(rs, "booking_id"),
                    uuid(rs, "consultation_id"),
                    rs.getString("booking_state"),
                    uuid(rs, "customer_id"),
                    uuid(rs, "expert_user_id"),
                    instant(rs, "started_at_server"),
                    instant(rs, "ended_at_server"),
                    rs.getLong("metered_seconds")),
            bookingId)
        .stream()
        .findFirst();
  }

  /** A call with the identity needed to authorize and meter it. */
  public Optional<CallRow> findCall(UUID callId) {
    return jdbc
        .query(
            "SELECT ca.id, ca.consultation_id, ca.provider_name, ca.room_name, ca.channel,"
                + " ca.token_hash, ca.started_at_server, ca.ended_at_server,"
                + " c.booking_id, c.ended_at_server AS consultation_ended_at,"
                + " c.metered_seconds AS consultation_metered, b.state AS booking_state,"
                + " b.customer_id, e.user_id AS expert_user_id"
                + " FROM calls ca"
                + " JOIN consultations c ON c.id = ca.consultation_id"
                + " JOIN bookings b ON b.id = c.booking_id"
                + " JOIN experts e ON e.id = b.expert_id"
                + " WHERE ca.id = ?",
            CALL_MAPPER,
            callId)
        .stream()
        .findFirst();
  }

  /** The live call for a consultation, if any. Enforces the one-open-call invariant on read. */
  public Optional<UUID> openCallForConsultation(UUID consultationId) {
    return jdbc
        .query(
            "SELECT id FROM calls WHERE consultation_id = ? AND ended_at_server IS NULL",
            (rs, rowNum) -> rs.getObject("id", UUID.class),
            consultationId)
        .stream()
        .findFirst();
  }

  /**
   * Opens a call. The partial unique index {@code calls_one_open_per_consultation_uidx} is the real
   * guard against a double-start across two instances; the caller checks first for a clean message.
   */
  public void insertCall(
      UUID callId,
      UUID consultationId,
      String provider,
      String roomName,
      String tokenHash,
      String channel,
      Instant startedAtServer) {
    jdbc.update(
        "INSERT INTO calls (id, consultation_id, provider_name, room_name, token_hash, channel,"
            + " started_at_server) VALUES (?, ?, ?, ?, ?, CAST(? AS VARCHAR(20)), ?)",
        callId,
        consultationId,
        provider,
        roomName,
        tokenHash,
        channel,
        timestamp(startedAtServer));
  }

  /** Closes a call. Idempotent: only the first close of a still-open call updates a row. */
  public int endCall(UUID callId, Instant endedAtServer) {
    return jdbc.update(
        "UPDATE calls SET ended_at_server = ? WHERE id = ? AND ended_at_server IS NULL",
        timestamp(endedAtServer),
        callId);
  }

  /**
   * Closes the consultation the call belongs to, stamping the metered seconds the call computed.
   *
   * <p>Only when the consultation is still open — a consultation ended by {@code /complete} keeps
   * its own metering, and a call must not rewrite it.
   */
  public int closeConsultation(
      UUID consultationId, Instant endedAtServer, long meteredSeconds, String endedBy) {
    return jdbc.update(
        "UPDATE consultations SET ended_at_server = ?, metered_seconds = ?, ended_by = ?"
            + " WHERE id = ? AND ended_at_server IS NULL",
        timestamp(endedAtServer),
        meteredSeconds,
        endedBy,
        consultationId);
  }

  // ------------------------------------------------------------------ mapping

  private static final RowMapper<CallRow> CALL_MAPPER = CallRepository::mapCall;

  private static CallRow mapCall(ResultSet rs, int rowNum) throws SQLException {
    return new CallRow(
        uuid(rs, "id"),
        uuid(rs, "consultation_id"),
        uuid(rs, "booking_id"),
        uuid(rs, "customer_id"),
        uuid(rs, "expert_user_id"),
        rs.getString("booking_state"),
        rs.getString("provider_name"),
        rs.getString("room_name"),
        rs.getString("channel"),
        rs.getString("token_hash"),
        instant(rs, "started_at_server"),
        instant(rs, "ended_at_server"),
        instant(rs, "consultation_ended_at"),
        rs.getLong("consultation_metered"));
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

  private static java.sql.Timestamp timestamp(Instant value) {
    return value == null ? null : java.sql.Timestamp.from(value);
  }

  public record CallContext(
      UUID bookingId,
      UUID consultationId,
      String bookingState,
      UUID customerId,
      UUID expertUserId,
      Instant consultationStartedAt,
      Instant consultationEndedAt,
      long consultationMeteredSeconds) {

    public boolean involves(UUID userId) {
      return userId != null && (userId.equals(customerId) || userId.equals(expertUserId));
    }
  }

  public record CallRow(
      UUID id,
      UUID consultationId,
      UUID bookingId,
      UUID customerId,
      UUID expertUserId,
      String bookingState,
      String providerName,
      String roomName,
      String channel,
      String tokenHash,
      Instant startedAtServer,
      Instant endedAtServer,
      Instant consultationEndedAt,
      long consultationMeteredSeconds) {

    public boolean involves(UUID userId) {
      return userId != null && (userId.equals(customerId) || userId.equals(expertUserId));
    }
  }
}
