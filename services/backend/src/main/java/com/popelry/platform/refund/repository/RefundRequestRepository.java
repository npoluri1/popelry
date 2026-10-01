package com.popelry.platform.refund.repository;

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
 * Refund-request persistence — Stage 8, item D3.
 *
 * <p>The money lookups (paid amount, already refunded) read the {@code payments}/{@code refunds}
 * tables directly rather than trusting anything the request carried. The request is a claim; the
 * tables are the facts, and eligibility is decided from them.
 */
@Repository
public class RefundRequestRepository {

  private static final String SELECT =
      "SELECT id, booking_id, payment_id, requested_by, reason, description, amount_minor,"
          + " expert_reversal_minor, state, eligibility, decided_by, decided_at, decision_notes,"
          + " refund_id, created_at FROM refund_requests";

  private final JdbcTemplate jdbc;

  public RefundRequestRepository(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  /** The booking's owning customer and state, or empty when the booking does not exist. */
  public Optional<BookingContext> bookingContext(UUID bookingId) {
    return jdbc
        .query(
            "SELECT customer_id, state FROM bookings WHERE id = ?",
            (rs, rowNum) ->
                new BookingContext(
                    rs.getObject("customer_id", UUID.class), rs.getString("state")),
            bookingId)
        .stream()
        .findFirst();
  }

  /** The most recent payment that can still be refunded, if any. */
  public Optional<RefundablePayment> refundablePayment(UUID bookingId) {
    return jdbc
        .query(
            "SELECT id, amount_minor, expert_earning_minor, currency, status FROM payments"
                + " WHERE booking_id = ? AND status IN ('CAPTURED','PARTIALLY_REFUNDED')"
                + " ORDER BY created_at DESC LIMIT 1",
            (rs, rowNum) ->
                new RefundablePayment(
                    rs.getObject("id", UUID.class),
                    rs.getLong("amount_minor"),
                    rs.getLong("expert_earning_minor"),
                    rs.getString("currency"),
                    rs.getString("status")),
            bookingId)
        .stream()
        .findFirst();
  }

  /** Sum of refunds already posted against a payment, matching {@code PaymentRepository}. */
  public long refundedTotal(UUID paymentId) {
    Long total =
        jdbc.queryForObject(
            "SELECT COALESCE(SUM(amount_minor), 0) FROM refunds WHERE payment_id = ?"
                + " AND status IN ('APPROVED','PARTIAL_REFUND','COMPLETED')",
            Long.class,
            paymentId);
    return total == null ? 0L : total;
  }

  /** The most recently posted refund for a payment — used to link an approved request to its entry. */
  public UUID latestRefundId(UUID paymentId) {
    return jdbc
        .query(
            "SELECT id FROM refunds WHERE payment_id = ? ORDER BY created_at DESC LIMIT 1",
            (rs, rowNum) -> rs.getObject("id", UUID.class),
            paymentId)
        .stream()
        .findFirst()
        .orElse(null);
  }

  public UUID insert(
      UUID bookingId,
      UUID paymentId,
      UUID requestedBy,
      String reason,
      String description,
      long amountMinor,
      long expertReversalMinor,
      String eligibility) {
    UUID id = UUID.randomUUID();
    jdbc.update(
        "INSERT INTO refund_requests (id, booking_id, payment_id, requested_by, reason,"
            + " description, amount_minor, expert_reversal_minor, eligibility)"
            + " VALUES (?, ?, ?, ?, CAST(? AS VARCHAR(60)), ?, ?, ?, CAST(? AS VARCHAR(20)))",
        id,
        bookingId,
        paymentId,
        requestedBy,
        reason,
        description,
        amountMinor,
        expertReversalMinor,
        eligibility);
    return id;
  }

  public Optional<RefundRequestRow> find(UUID id) {
    return jdbc.query(SELECT + " WHERE id = ?", MAPPER, id).stream().findFirst();
  }

  public List<RefundRequestRow> listForRequester(UUID requestedBy) {
    return jdbc.query(
        SELECT + " WHERE requested_by = ? ORDER BY created_at DESC", MAPPER, requestedBy);
  }

  public List<RefundRequestRow> queue(String state) {
    if (state == null || state.isBlank()) {
      return jdbc.query(SELECT + " ORDER BY created_at ASC", MAPPER);
    }
    return jdbc.query(
        SELECT + " WHERE state = CAST(? AS VARCHAR(20)) ORDER BY created_at ASC", MAPPER, state);
  }

  /** Moves a pending request to its decision. Returns rows updated (0 when already decided). */
  public int decide(
      UUID id, String state, UUID decidedBy, String notes, UUID refundId) {
    return jdbc.update(
        "UPDATE refund_requests SET state = CAST(? AS VARCHAR(20)), decided_by = ?,"
            + " decided_at = now(), decision_notes = ?, refund_id = ? WHERE id = ? AND state = 'PENDING'",
        state,
        decidedBy,
        notes,
        refundId,
        id);
  }

  // ------------------------------------------------------------------ mapping

  private static final RowMapper<RefundRequestRow> MAPPER = RefundRequestRepository::map;

  private static RefundRequestRow map(ResultSet rs, int rowNum) throws SQLException {
    return new RefundRequestRow(
        uuid(rs, "id"),
        uuid(rs, "booking_id"),
        uuid(rs, "payment_id"),
        uuid(rs, "requested_by"),
        rs.getString("reason"),
        rs.getString("description"),
        rs.getLong("amount_minor"),
        rs.getLong("expert_reversal_minor"),
        rs.getString("state"),
        rs.getString("eligibility"),
        uuid(rs, "decided_by"),
        instant(rs, "decided_at"),
        rs.getString("decision_notes"),
        uuid(rs, "refund_id"),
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

  public record BookingContext(UUID customerId, String state) {}

  public record RefundablePayment(
      UUID id, long amountMinor, long expertEarningMinor, String currency, String status) {}

  public record RefundRequestRow(
      UUID id,
      UUID bookingId,
      UUID paymentId,
      UUID requestedBy,
      String reason,
      String description,
      long amountMinor,
      long expertReversalMinor,
      String state,
      String eligibility,
      UUID decidedBy,
      Instant decidedAt,
      String decisionNotes,
      UUID refundId,
      Instant createdAt) {}
}
