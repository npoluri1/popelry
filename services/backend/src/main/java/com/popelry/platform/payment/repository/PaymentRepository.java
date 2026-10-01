package com.popelry.platform.payment.repository;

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
 * Payment and refund persistence.
 *
 * <p>{@code payments.idempotency_key} is `UNIQUE` in the schema (V1) — the database is the real
 * guard against double-charging, and the pre-read in the service is only the fast path that turns a
 * retry into the original row instead of a constraint violation.
 */
@Repository
public class PaymentRepository {

  private static final String SELECT =
      "SELECT id, customer_id, booking_id, provider, provider_payment_id, idempotency_key,"
          + " amount_minor, currency, tax_minor, platform_fee_minor, provider_fee_minor,"
          + " expert_earning_minor, status, failure_code, created_at, captured_at"
          + " FROM payments";

  private final JdbcTemplate jdbc;

  public PaymentRepository(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  public Optional<PaymentRow> findById(UUID id) {
    return jdbc.query(SELECT + " WHERE id = ?", MAPPER, id).stream().findFirst();
  }

  public Optional<PaymentRow> findByIdempotencyKey(String idempotencyKey) {
    if (idempotencyKey == null || idempotencyKey.isBlank()) {
      return Optional.empty();
    }
    return jdbc.query(SELECT + " WHERE idempotency_key = ?", MAPPER, idempotencyKey).stream()
        .findFirst();
  }

  public Optional<PaymentRow> findCapturedForBooking(UUID bookingId) {
    return jdbc
        .query(
            SELECT + " WHERE booking_id = ? AND status IN ('CAPTURED','PARTIALLY_REFUNDED')",
            MAPPER,
            bookingId)
        .stream()
        .findFirst();
  }

  /**
   * Resolves the payment a provider's own payment reference belongs to. The webhook path uses this
   * when the payload carries only the provider's id — the column a capture writes back.
   */
  public Optional<PaymentRow> findByProviderPaymentId(String providerPaymentId) {
    if (providerPaymentId == null || providerPaymentId.isBlank()) {
      return Optional.empty();
    }
    return jdbc.query(SELECT + " WHERE provider_payment_id = ?", MAPPER, providerPaymentId).stream()
        .findFirst();
  }

  public UUID insert(
      UUID customerId,
      UUID bookingId,
      String provider,
      String providerPaymentId,
      String idempotencyKey,
      long amountMinor,
      String currency,
      long taxMinor,
      long platformFeeMinor,
      long expertEarningMinor) {
    UUID id = UUID.randomUUID();
    jdbc.update(
        "INSERT INTO payments (id, customer_id, booking_id, provider, provider_payment_id,"
            + " idempotency_key, amount_minor, currency, tax_minor, platform_fee_minor,"
            + " expert_earning_minor, status)"
            + " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'CREATED')",
        id,
        customerId,
        bookingId,
        provider,
        providerPaymentId,
        idempotencyKey,
        amountMinor,
        currency,
        taxMinor,
        platformFeeMinor,
        expertEarningMinor);
    return id;
  }

  /** Marks the charge captured. Returns rows updated — 0 means someone else got there first. */
  public int markCaptured(UUID id, String providerPaymentId) {
    return jdbc.update(
        "UPDATE payments SET status = 'CAPTURED', provider_payment_id ="
            + " COALESCE(provider_payment_id, ?), captured_at = now() WHERE id = ? AND status IN"
            + " ('CREATED','REQUIRES_ACTION','AUTHORIZED')",
        providerPaymentId,
        id);
  }

  public int markFailed(UUID id, String failureCode, String failureReason) {
    return jdbc.update(
        "UPDATE payments SET status = 'FAILED', failure_code = ?, failure_reason = ?"
            + " WHERE id = ? AND status IN ('CREATED','REQUIRES_ACTION','AUTHORIZED')",
        failureCode,
        failureReason,
        id);
  }

  /**
   * Advances the refund status after a refund is recorded, so the payment row reflects what the
   * customer actually experienced. A refund that leaves the payment saying CAPTURED reads as money
   * the customer still owes.
   */
  /**
   * Advances the refund status from the refunded total.
   *
   * @param refundedTotalMinor the sum of approved refunds — passed in rather than derived here so
   *     the caller computes it from the refunds table once, in the same transaction it posted the
   *     reversal in
   */
  public int applyRefundStatus(UUID id, long refundedTotalMinor) {
    return jdbc.update(
        "UPDATE payments SET status = CASE WHEN ? >= amount_minor"
            + " THEN 'REFUNDED' ELSE 'PARTIALLY_REFUNDED' END WHERE id = ?",
        refundedTotalMinor,
        id);
  }

  public long refundedTotal(UUID id) {
    Long total =
        jdbc.queryForObject(
            "SELECT COALESCE(SUM(amount_minor), 0) FROM refunds WHERE payment_id = ?"
                + " AND status IN ('APPROVED','PARTIAL_REFUND','COMPLETED')",
            Long.class,
            id);
    return total == null ? 0L : total;
  }

  // ----------------------------------------------------------------- refunds

  public UUID insertRefund(
      UUID paymentId,
      UUID bookingId,
      UUID requestedBy,
      String reason,
      long amountMinor,
      long expertReversalMinor,
      String currency,
      UUID reviewedBy) {
    UUID id = UUID.randomUUID();
    jdbc.update(
        "INSERT INTO refunds (id, payment_id, booking_id, requested_by, reason, amount_minor,"
            + " expert_reversal_minor, currency, status, reviewed_by, reviewed_at)"
            + " VALUES (?, ?, ?, ?, CAST(? AS VARCHAR(60)), ?, ?, ?, 'APPROVED', ?, now())",
        id,
        paymentId,
        bookingId,
        requestedBy,
        reason,
        amountMinor,
        expertReversalMinor,
        currency,
        reviewedBy);
    return id;
  }

  public List<RefundRow> refundsFor(UUID paymentId) {
    return jdbc.query(
        "SELECT id, payment_id, booking_id, requested_by, reason, amount_minor,"
            + " expert_reversal_minor, currency, status, created_at FROM refunds"
            + " WHERE payment_id = ? ORDER BY created_at",
        (rs, rowNum) ->
            new RefundRow(
                uuid(rs, "id"),
                uuid(rs, "payment_id"),
                uuid(rs, "booking_id"),
                uuid(rs, "requested_by"),
                rs.getString("reason"),
                rs.getLong("amount_minor"),
                rs.getLong("expert_reversal_minor"),
                rs.getString("currency"),
                rs.getString("status"),
                instant(rs, "created_at")),
        paymentId);
  }

  // ------------------------------------------------------------------ mapping

  private static final RowMapper<PaymentRow> MAPPER = PaymentRepository::map;

  private static PaymentRow map(ResultSet rs, int rowNum) throws SQLException {
    return new PaymentRow(
        uuid(rs, "id"),
        uuid(rs, "customer_id"),
        uuid(rs, "booking_id"),
        rs.getString("provider"),
        rs.getString("provider_payment_id"),
        rs.getString("idempotency_key"),
        rs.getLong("amount_minor"),
        rs.getString("currency"),
        rs.getLong("tax_minor"),
        rs.getLong("platform_fee_minor"),
        rs.getLong("provider_fee_minor"),
        rs.getLong("expert_earning_minor"),
        rs.getString("status"),
        rs.getString("failure_code"),
        instant(rs, "created_at"),
        instant(rs, "captured_at"));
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

  public record PaymentRow(
      UUID id,
      UUID customerId,
      UUID bookingId,
      String provider,
      String providerPaymentId,
      String idempotencyKey,
      long amountMinor,
      String currency,
      long taxMinor,
      long platformFeeMinor,
      long providerFeeMinor,
      long expertEarningMinor,
      String status,
      String failureCode,
      Instant createdAt,
      Instant capturedAt) {}

  public record RefundRow(
      UUID id,
      UUID paymentId,
      UUID bookingId,
      UUID requestedBy,
      String reason,
      long amountMinor,
      long expertReversalMinor,
      String currency,
      String status,
      Instant createdAt) {}
}
