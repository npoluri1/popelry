package com.popelry.platform.refund.service;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.popelry.platform.booking.service.BookingService;
import com.popelry.platform.common.audit.AuditRepository;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import com.popelry.platform.payment.service.PaymentService;
import com.popelry.platform.refund.repository.RefundRequestRepository;
import com.popelry.platform.refund.repository.RefundRequestRepository.RefundRequestRow;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Customer-initiated refund requests — Stage 8, item D3.
 *
 * <p>The customer asks; staff decide; the money moves through the Stage 5 refund operation and its
 * reversing ledger entry. Nothing here lets a customer reach the ledger — the request is a claim in
 * a queue, and the approval is the existing staff-authorized money path.
 *
 * <p>Eligibility is computed from the payments/refunds tables by {@link RefundPolicy} when the
 * request is made, and stored, so the queue shows what was eligible at the time rather than
 * re-deriving it against a payment that may have changed. Even so, approval re-validates through
 * {@code PaymentService.refund}, which refuses an over-refund on its own.
 */
@Service
public class RefundRequestService {

  private static final Logger log = LoggerFactory.getLogger(RefundRequestService.class);

  private static final Set<String> REASONS =
      Set.of(
          "TECHNICAL_FAILURE",
          "EXPERT_NO_SHOW",
          "CUSTOMER_CANCELLATION",
          "DUPLICATE_PAYMENT",
          "SERVICE_DISPUTE",
          "UNAUTHORIZED");
  private static final Set<String> DECIDABLE_STATES = Set.of("PENDING");

  private final RefundRequestRepository requests;
  private final PaymentService payments;
  private final AuditRepository audit;

  public RefundRequestService(
      RefundRequestRepository requests, PaymentService payments, AuditRepository audit) {
    this.requests = requests;
    this.payments = payments;
    this.audit = audit;
  }

  /** Files a customer's refund request. */
  @Transactional
  public RefundRequestView request(
      BookingService.Actor actor,
      UUID bookingId,
      String reason,
      String description,
      Long requestedAmountMinor) {
    RefundRequestRepository.BookingContext booking =
        requests
            .bookingContext(bookingId)
            .orElseThrow(
                () ->
                    new BusinessRuleException(
                        ErrorCode.NOT_FOUND,
                        "Booking not found",
                        Map.of("booking_id", bookingId.toString())));
    if (actor.userId() == null || !actor.userId().equals(booking.customerId())) {
      throw new BusinessRuleException(
          ErrorCode.FORBIDDEN,
          "Only the customer on the booking can request a refund",
          Map.of("booking_id", bookingId.toString()));
    }

    String normalisedReason =
        reason == null ? "" : reason.trim().toUpperCase(Locale.ROOT);
    if (!REASONS.contains(normalisedReason)) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "reason must be one of " + REASONS,
          Map.of("reason", reason));
    }

    RefundRequestRepository.RefundablePayment payment =
        requests
            .refundablePayment(bookingId)
            .orElseThrow(
                () ->
                    new BusinessRuleException(
                        ErrorCode.VALIDATION_ERROR,
                        "There is no captured payment to refund on this booking",
                        Map.of("booking_id", bookingId.toString())));

    long alreadyRefunded = requests.refundedTotal(payment.id());
    RefundPolicy.Decision decision =
        RefundPolicy.evaluate(
            payment.amountMinor(), alreadyRefunded, requestedAmountMinor == null ? 0 : requestedAmountMinor);
    if (!decision.isEligible()) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "This booking has already been fully refunded",
          Map.of("paid_minor", payment.amountMinor(), "refunded_minor", alreadyRefunded));
    }

    long expertReversal =
        RefundPolicy.expertReversal(
            payment.expertEarningMinor(), payment.amountMinor(), decision.refundableMinor());

    UUID id;
    try {
      id =
          requests.insert(
              bookingId,
              payment.id(),
              actor.userId(),
              normalisedReason,
              description,
              decision.refundableMinor(),
              expertReversal,
              decision.eligibility().name());
    } catch (DataIntegrityViolationException alreadyOpen) {
      throw new BusinessRuleException(
          ErrorCode.DUPLICATE_REQUEST,
          "A refund request for this booking is already pending",
          Map.of("booking_id", bookingId.toString()));
    }

    audit(actor, "REFUND_REQUESTED", id, "{\"amount_minor\":" + decision.refundableMinor() + "}");
    return view(requests.find(id).orElseThrow());
  }

  @Transactional(readOnly = true)
  public List<RefundRequestView> listMine(BookingService.Actor actor) {
    return requests.listForRequester(actor.userId()).stream()
        .map(RefundRequestService::view)
        .toList();
  }

  /** Staff queue, optionally filtered by state. */
  @Transactional(readOnly = true)
  public List<RefundRequestView> queue(String state) {
    String normalised =
        state == null || state.isBlank() ? null : state.trim().toUpperCase(Locale.ROOT);
    return requests.queue(normalised).stream().map(RefundRequestService::view).toList();
  }

  /**
   * Staff decision.
   *
   * <p>Approve posts the refund through the existing money path (which re-validates and writes the
   * reversing ledger entry); reject records why. Both are audited. A second decision on an
   * already-decided request is refused rather than applied twice.
   */
  @Transactional
  public RefundRequestView decide(
      BookingService.Actor actor, UUID requestId, boolean approve, String notes) {
    RefundRequestRow request =
        requests
            .find(requestId)
            .orElseThrow(
                () ->
                    new BusinessRuleException(
                        ErrorCode.NOT_FOUND,
                        "Refund request not found",
                        Map.of("request_id", requestId.toString())));
    if (!DECIDABLE_STATES.contains(request.state())) {
      throw new BusinessRuleException(
          ErrorCode.INVALID_STATE_TRANSITION,
          "This refund request has already been decided",
          Map.of("current_state", request.state()));
    }

    UUID refundId = null;
    if (approve) {
      payments.refund(
          paymentActor(actor),
          request.paymentId(),
          request.reason(),
          request.amountMinor(),
          request.expertReversalMinor());
      refundId = requests.latestRefundId(request.paymentId());
    }

    int updated =
        requests.decide(
            requestId,
            approve ? "APPROVED" : "REJECTED",
            actor.userId(),
            notes,
            refundId);
    if (updated != 1) {
      // Another operator decided it between our read and write.
      throw new BusinessRuleException(
          ErrorCode.CONCURRENT_MODIFICATION,
          "This refund request was decided by someone else",
          Map.of("request_id", requestId.toString()));
    }

    audit(
        actor,
        approve ? "REFUND_REQUEST_APPROVED" : "REFUND_REQUEST_REJECTED",
        requestId,
        "{\"refund_id\":\"" + refundId + "\"}");
    return view(requests.find(requestId).orElseThrow());
  }

  // ------------------------------------------------------------------ helpers

  private static PaymentService.Actor paymentActor(BookingService.Actor actor) {
    return new PaymentService.Actor(
        actor.userId(), actor.roles(), actor.countryCode(), actor.ipAddress(), actor.userAgent());
  }

  private static RefundRequestView view(RefundRequestRow row) {
    return new RefundRequestView(
        row.id(),
        row.bookingId(),
        row.paymentId(),
        row.reason(),
        row.description(),
        row.amountMinor(),
        row.expertReversalMinor(),
        row.state(),
        row.eligibility(),
        row.decisionNotes(),
        row.refundId(),
        row.createdAt(),
        row.decidedAt());
  }

  private void audit(BookingService.Actor actor, String action, UUID resourceId, String after) {
    try {
      audit.record(
          actor.userId(),
          actor.roles() == null || actor.roles().isEmpty() ? "CUSTOMER" : actor.roles().get(0),
          action,
          "refund_request",
          resourceId,
          null,
          after,
          null,
          actor.ipAddress(),
          actor.userAgent(),
          actor.countryCode());
    } catch (RuntimeException auditFailure) {
      log.warn("could not record audit for refund request {}: {}", resourceId, auditFailure.getMessage());
    }
  }

  public record RefundRequestView(
      UUID id,
      @JsonProperty("booking_id") UUID bookingId,
      @JsonProperty("payment_id") UUID paymentId,
      String reason,
      String description,
      @JsonProperty("amount_minor") long amountMinor,
      @JsonProperty("expert_reversal_minor") long expertReversalMinor,
      String state,
      String eligibility,
      @JsonProperty("decision_notes") String decisionNotes,
      @JsonProperty("refund_id") UUID refundId,
      @JsonProperty("created_at") Instant createdAt,
      @JsonProperty("decided_at") Instant decidedAt) {}
}
