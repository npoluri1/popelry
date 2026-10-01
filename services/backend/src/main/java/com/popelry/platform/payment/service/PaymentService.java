package com.popelry.platform.payment.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.popelry.platform.booking.domain.BookingState;
import com.popelry.platform.booking.domain.BookingStateMachine;
import com.popelry.platform.booking.repository.BookingRepository;
import com.popelry.platform.booking.repository.BookingRepository.BookingRow;
import com.popelry.platform.booking.service.BookingService;
import com.popelry.platform.common.audit.AuditRepository;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import com.popelry.platform.ledger.domain.LedgerEntry;
import com.popelry.platform.ledger.service.LedgerPostingRepository;
import com.popelry.platform.ledger.service.LedgerService;
import com.popelry.platform.payment.repository.PaymentRepository;
import com.popelry.platform.payment.repository.PaymentRepository.PaymentRow;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Payment capture, confirmation and refunds — Stage 5.
 *
 * <p>The invariants this class exists to hold, in the order the FSD states them:
 *
 * <ol>
 *   <li><b>A retried request never double-charges</b> (rule 3). The capture is keyed on the
 *       booking's own idempotency chain: the payment is created once, keyed by the booking, and
 *       {@code markCaptured} is a conditional update that returns 0 when someone else captured
 *       first. Two concurrent confirmations race a compare-and-set, not a read-then-write.
 *   <li><b>The ledger is the source of truth</b> (rule 2). The charge posts balanced legs —
 *       customer debit, expert credit, platform credit — inside the same transaction that marks the
 *       payment CAPTURED. Balances are read from the ledger, never from the payments table.
 *   <li><b>Refunds are reversing entries</b> (rule 10). A refund posts the exact mirror of the
 *       charge and appends refund rows; nothing is updated in place.
 * </ol>
 *
 * <p><b>Provider transport.</b> {@code CAPTURED} is reached through the signature-verified webhook
 * ({@code /v1/webhooks/payments/razorpay|stripe}, HMAC verification, replay protection and a
 * dead-letter queue in {@code payment/webhook/}). The former dev seams that reached the same state
 * locally are deleted, not switched off. A live Razorpay/Stripe SDK call-out is the remaining
 * piece: {@link #capture} is the operation the provider adapter calls back into, and the money-path
 * invariants are enforced here regardless of transport, which is what makes the adapter safe to
 * add.
 */
@Service
public class PaymentService {

  private static final Logger log = LoggerFactory.getLogger(PaymentService.class);

  private final PaymentRepository payments;
  private final BookingRepository bookings;
  private final BookingService bookingService;
  private final LedgerService ledger;
  private final LedgerPostingRepository ledgerPosting;
  private final PricingEngine pricingEngine;
  private final com.popelry.platform.catalog.repository.CatalogRepository catalog;
  private final AuditRepository audit;
  private final ObjectMapper objectMapper;
  private final BookingStateMachine stateMachine;

  public PaymentService(
      PaymentRepository payments,
      BookingRepository bookings,
      BookingService bookingService,
      LedgerService ledger,
      LedgerPostingRepository ledgerPosting,
      PricingEngine pricingEngine,
      com.popelry.platform.catalog.repository.CatalogRepository catalog,
      AuditRepository audit,
      ObjectMapper objectMapper,
      BookingStateMachine stateMachine) {
    this.payments = payments;
    this.bookings = bookings;
    this.bookingService = bookingService;
    this.ledger = ledger;
    this.ledgerPosting = ledgerPosting;
    this.pricingEngine = pricingEngine;
    this.catalog = catalog;
    this.audit = audit;
    this.objectMapper = objectMapper;
    this.stateMachine = stateMachine;
  }

  // -------------------------------------------------------------------- create

  /**
   * Creates the payment for a booking awaiting payment, moving the booking to PENDING_PAYMENT.
   *
   * <p>The amount is always computed from the booking's own price snapshot, never from the client.
   * The snapshot records what the customer agreed to at creation; pricing from anywhere else is a
   * tampered quote.
   */
  @Transactional
  public PaymentView create(Actor actor, UUID bookingId, String provider, String idempotencyKey) {
    if (idempotencyKey == null || idempotencyKey.isBlank()) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR, "Idempotency-Key header is required for payments");
    }
    BookingRow booking =
        bookings
            .findById(bookingId)
            .orElseThrow(
                () ->
                    new BusinessRuleException(
                        ErrorCode.NOT_FOUND,
                        "Booking not found",
                        Map.of("booking_id", bookingId.toString())));
    requireCustomer(actor, booking);

    var replay = payments.findByIdempotencyKey(idempotencyKey);
    if (replay.isPresent()) {
      return toView(replay.get());
    }

    if (!"CREATED".equals(booking.state())) {
      throw new BusinessRuleException(
          ErrorCode.INVALID_STATE_TRANSITION,
          "Booking cannot be paid from state %s".formatted(booking.state()),
          Map.of("current_state", booking.state()));
    }

    JsonNode snapshot = parseSnapshot(booking);
    long unitPrice =
        "FIXED".equals(booking.pricingModelApplied())
            ? snapshot.path("fixed_price_minor").asLong(0)
            : snapshot.path("unit_price_minor").asLong(0);
    if (unitPrice <= 0) {
      throw new BusinessRuleException(
          ErrorCode.PRICING_NOT_CONFIGURED,
          "The booking's price snapshot carries no price",
          Map.of("booking_id", bookingId.toString()));
    }

    // The split comes from the pricing engine — configuration, never arithmetic inline here. The
    // booking carries the category for the rule lookup; the expert's own rate set the gross in the
    // snapshot, and the rule sets the commission. No rule for the market is PRICING_NOT_CONFIGURED,
    // never a silent 100%-expert fallback that would book revenue at zero.
    UUID expertId = booking.expertId();
    PricingEngine.PriceBreakdown breakdown;
    try {
      breakdown =
          pricingEngine.compute(
              new PricingEngine.PriceRequest(
                  booking.countryCode(),
                  booking.currency(),
                  categoryKeyOf(booking.categoryId()),
                  null,
                  expertId,
                  "FIXED".equals(booking.pricingModelApplied())
                      ? PricingEngine.PricingModel.FIXED
                      : PricingEngine.PricingModel.PER_MINUTE,
                  1.0));
    } catch (BusinessRuleException noRule) {
      // The expert's snapshot is the agreed price; without a commission rule the charge cannot be
      // split, so the honest failure is the same code the pricing engine raises.
      throw new BusinessRuleException(
          ErrorCode.PRICING_NOT_CONFIGURED,
          "No pricing rule configures the platform commission for this market",
          Map.of("booking_id", bookingId.toString()));
    }
    long amountMinor = unitPrice;
    long expertShare = amountMinor - breakdown.platformFeeMinor();
    if (expertShare < 0) {
      expertShare = 0;
    }
    long platformFee = amountMinor - expertShare;

    String resolvedProvider = provider == null || provider.isBlank() ? "MOCK" : provider;
    UUID paymentId =
        payments.insert(
            actor.userId(),
            booking.id(),
            resolvedProvider,
            null,
            idempotencyKey,
            amountMinor,
            booking.currency(),
            0,
            platformFee,
            expertShare);

    bookingService.requestPayment(bookingActor(actor), bookingId);
    audit(
        actor,
        "PAYMENT_CREATED",
        paymentId,
        Map.of("booking_id", bookingId.toString(), "amount_minor", amountMinor));

    return get(actor, paymentId);
  }

  // ------------------------------------------------------------------- capture

  /**
   * Captures a payment and posts the ledger charge.
   *
   * <p>Idempotent twice over: a retry with the same key replays the original payment, and two
   * concurrent captures for the same payment race the conditional {@code markCaptured} update — the
   * loser sees {@code updated == 0} and returns the winner's result instead of posting a second
   * ledger charge.
   */
  @Transactional
  public PaymentView capture(Actor actor, UUID paymentId, String providerPaymentId) {
    PaymentRow payment = payments.findById(paymentId).orElseThrow(() -> notFound(paymentId));

    if ("CAPTURED".equals(payment.status()) || "PARTIALLY_REFUNDED".equals(payment.status())) {
      return toView(payment); // Already captured. A retry is the same charge, never a second one.
    }
    if (!List.of("CREATED", "REQUIRES_ACTION", "AUTHORIZED").contains(payment.status())) {
      throw new BusinessRuleException(
          ErrorCode.INVALID_STATE_TRANSITION,
          "Payment cannot be captured from state " + payment.status(),
          Map.of("current_state", payment.status()));
    }

    int updated = payments.markCaptured(paymentId, providerPaymentId);
    if (updated != 1) {
      // Another writer captured first; return what the payment actually is now.
      return toView(payments.findById(paymentId).orElseThrow(() -> notFound(paymentId)));
    }

    // Render directly rather than through get(): the webhook path arrives as a system actor with
    // no user id, and re-checking customer authorization here would reject the very transport that
    // confirms payment. Authorization for the customer-facing read lives in get().

    // The charge posts inside the same transaction as the capture: a crash between them is a
    // payment that is not charged, not money that moved with no ledger entry.
    LedgerEntry charge =
        ledger.consultationCharge(
            payment.bookingId(),
            payment.id(),
            payment.amountMinor(),
            payment.expertEarningMinor(),
            payment.currency(),
            Instant.now());
    ledgerPosting.post(charge);

    if (payment.bookingId() != null) {
      bookingService.markPaid(bookingActor(actor), payment.bookingId());
    }
    audit(
        actor,
        "PAYMENT_CAPTURED",
        payment.id(),
        Map.of(
            "amount_minor", payment.amountMinor(),
            "expert_earning_minor", payment.expertEarningMinor(),
            "platform_fee_minor", payment.platformFeeMinor()));

    return toView(payments.findById(paymentId).orElseThrow(() -> notFound(paymentId)));
  }

  // ------------------------------------------------------------------- refunds

  /**
   * Records an approved refund and posts its reversing entry.
   *
   * <p>Staff-authorised by the controller. The split is policy: {@code expertReversalMinor} comes
   * out of the expert's share, the remainder out of platform commission. Neither is ever recomputed
   * from a client value.
   */
  @Transactional
  public PaymentView refund(
      Actor actor, UUID paymentId, String reason, long amountMinor, long expertReversalMinor) {
    PaymentRow payment = payments.findById(paymentId).orElseThrow(() -> notFound(paymentId));

    if (!List.of("CAPTURED", "PARTIALLY_REFUNDED").contains(payment.status())) {
      throw new BusinessRuleException(
          ErrorCode.INVALID_STATE_TRANSITION,
          "Only a captured payment can be refunded",
          Map.of("current_state", payment.status()));
    }
    if (amountMinor <= 0) {
      throw new BusinessRuleException(ErrorCode.VALIDATION_ERROR, "Refund amount must be positive");
    }
    if (amountMinor > payment.amountMinor() - payments.refundedTotal(paymentId)) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "Refund exceeds the amount actually paid",
          Map.of("paid_minor", payment.amountMinor(), "requested_minor", amountMinor));
    }
    if (expertReversalMinor > payment.expertEarningMinor()) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "Expert reversal exceeds the expert's earning on this payment");
    }

    UUID refundId =
        payments.insertRefund(
            payment.id(),
            payment.bookingId(),
            actor.userId(),
            reason,
            amountMinor,
            expertReversalMinor,
            payment.currency(),
            actor.userId());

    LedgerEntry reversal =
        ledger.refund(
            payment.bookingId(),
            payment.id(),
            refundId,
            amountMinor,
            expertReversalMinor,
            payment.currency(),
            Instant.now());
    ledgerPosting.post(reversal);

    payments.applyRefundStatus(payment.id(), payments.refundedTotal(payment.id()));
    if (payment.bookingId() != null) {
      moveBookingToRefunded(actor, payment.bookingId());
    }
    audit(
        actor,
        "REFUND_POSTED",
        refundId,
        Map.of(
            "payment_id",
            paymentId.toString(),
            "amount_minor",
            amountMinor,
            "expert_reversal_minor",
            expertReversalMinor,
            "reason",
            String.valueOf(reason)));

    return get(actor, paymentId);
  }

  // ---------------------------------------------------------------------- read

  @Transactional(readOnly = true)
  public PaymentView get(Actor actor, UUID paymentId) {
    PaymentRow payment = payments.findById(paymentId).orElseThrow(() -> notFound(paymentId));
    requireCanRead(actor, payment);
    return toView(payment);
  }

  @Transactional(readOnly = true)
  public List<RefundView> refunds(Actor actor, UUID paymentId) {
    PaymentRow payment = payments.findById(paymentId).orElseThrow(() -> notFound(paymentId));
    requireCanRead(actor, payment);
    return payments.refundsFor(paymentId).stream().map(PaymentService::toRefundView).toList();
  }

  /** Ledger-derived balances for the observability endpoints. Never summed from payments. */
  @Transactional(readOnly = true)
  public Map<String, Long> ledgerBalances(String currency) {
    return Map.of(
        "expert_payable",
        ledgerPosting.signedBalance(
            com.popelry.platform.ledger.domain.LedgerAccount.EXPERT_PAYABLE, currency),
        "platform_revenue",
        ledgerPosting.signedBalance(
            com.popelry.platform.ledger.domain.LedgerAccount.PLATFORM_REVENUE, currency),
        "customer_payable",
        ledgerPosting.signedBalance(
            com.popelry.platform.ledger.domain.LedgerAccount.CUSTOMER_PAYABLE, currency));
  }

  // ------------------------------------------------------------------- helpers

  /**
   * Bridges this service's actor into the booking service's. The two are structurally identical;
   * the explicit mapping keeps the module boundary honest rather than sharing a type across it.
   */
  private static BookingService.Actor bookingActor(Actor actor) {
    return new BookingService.Actor(
        actor.userId(), actor.roles(), actor.countryCode(), actor.ipAddress(), actor.userAgent());
  }

  /**
   * Moves the booking to {@code REFUNDED} when the state machine permits it.
   *
   * <p>The legality is checked here, before the call, rather than by catching a rejection from
   * {@link BookingService#transitionToRefunded}. Catching a {@code @Transactional} method's
   * exception inside the same transaction marks it rollback-only, so the catch that used to live
   * here did the opposite of its intent: a refund that could not move the booking also rolled back
   * the refund itself. A terminal state (a no-show, say) with no legal refund transition now skips
   * the booking move and leaves the money refunded, which is the honest outcome.
   */
  private void moveBookingToRefunded(Actor actor, UUID bookingId) {
    BookingRow booking = bookings.findById(bookingId).orElse(null);
    if (booking == null) {
      return;
    }
    BookingState from = booking.stateEnum();
    if (!stateMachine.canTransition(from, BookingState.REFUNDED)) {
      log.warn(
          "refund posted for booking {} but {} has no legal REFUNDED transition; booking state"
              + " left unchanged",
          bookingId,
          from);
      return;
    }
    bookingService.transitionToRefunded(bookingActor(actor), bookingId);
  }

  private static final java.util.Set<String> STAFF_ROLES =
      java.util.Set.of("SUPPORT", "COMPLIANCE", "ADMIN", "SUPER_ADMIN", "COUNTRY_ADMIN");

  /** A payment is readable by the customer who made it and by staff. Nobody else. */
  private static void requireCanRead(Actor actor, PaymentRow payment) {
    if (actor.userId() != null && actor.userId().equals(payment.customerId())) {
      return;
    }
    if (actor.roles() != null && actor.roles().stream().anyMatch(STAFF_ROLES::contains)) {
      return;
    }
    throw new BusinessRuleException(
        ErrorCode.FORBIDDEN,
        "You do not have access to this payment",
        Map.of("payment_id", payment.id().toString()));
  }

  private static void requireCustomer(Actor actor, BookingRow booking) {
    if (actor.userId() == null || !actor.userId().equals(booking.customerId())) {
      throw new BusinessRuleException(
          ErrorCode.FORBIDDEN, "You do not have access to this booking");
    }
  }

  private BusinessRuleException notFound(UUID paymentId) {
    return new BusinessRuleException(
        ErrorCode.NOT_FOUND, "Payment not found", Map.of("payment_id", paymentId.toString()));
  }

  /** Resolves the category's machine key for the pricing-rule lookup. */
  private String categoryKeyOf(UUID categoryId) {
    return catalog
        .category(categoryId)
        .map(com.popelry.platform.catalog.repository.CatalogRepository.CategoryRow::key)
        .orElse(null);
  }

  private JsonNode parseSnapshot(BookingRow booking) {
    try {
      return objectMapper.readTree(
          booking.priceSnapshotJson() == null ? "{}" : booking.priceSnapshotJson());
    } catch (com.fasterxml.jackson.core.JsonProcessingException e) {
      throw new BusinessRuleException(
          ErrorCode.INTERNAL_ERROR, "Booking price snapshot is unreadable");
    }
  }

  private void audit(Actor actor, String action, UUID resourceId, Map<String, Object> after) {
    try {
      audit.record(
          actor.userId(),
          actor.roles().isEmpty() ? "SYSTEM" : actor.roles().get(0),
          action,
          "payment",
          resourceId,
          null,
          writeJson(after),
          null,
          actor.ipAddress(),
          actor.userAgent(),
          actor.countryCode());
    } catch (RuntimeException auditFailed) {
      log.error("could not write audit row action={} payment={}", action, resourceId, auditFailed);
    }
  }

  private String writeJson(Object value) {
    try {
      return objectMapper.writeValueAsString(value);
    } catch (com.fasterxml.jackson.core.JsonProcessingException e) {
      throw new IllegalStateException("Could not serialise payment audit payload", e);
    }
  }

  private static PaymentView toView(PaymentRow row) {
    return new PaymentView(
        row.id(),
        row.bookingId(),
        row.provider(),
        row.amountMinor(),
        row.currency(),
        row.taxMinor(),
        row.platformFeeMinor(),
        row.expertEarningMinor(),
        row.status(),
        row.failureCode(),
        row.createdAt(),
        row.capturedAt());
  }

  private static RefundView toRefundView(PaymentRepository.RefundRow row) {
    return new RefundView(
        row.id(),
        row.paymentId(),
        row.reason(),
        row.amountMinor(),
        row.expertReversalMinor(),
        row.currency(),
        row.status(),
        row.createdAt());
  }

  // --------------------------------------------------------------------- types

  /** The caller. For the provider webhook path this is a system actor with no user id. */
  public record Actor(
      UUID userId, List<String> roles, String countryCode, String ipAddress, String userAgent) {}

  public record PaymentView(
      UUID id,
      UUID bookingId,
      String provider,
      @com.fasterxml.jackson.annotation.JsonProperty("amount_minor") long amountMinor,
      String currency,
      @com.fasterxml.jackson.annotation.JsonProperty("tax_minor") long taxMinor,
      @com.fasterxml.jackson.annotation.JsonProperty("platform_fee_minor") long platformFeeMinor,
      @com.fasterxml.jackson.annotation.JsonProperty("expert_earning_minor")
          long expertEarningMinor,
      String status,
      @com.fasterxml.jackson.annotation.JsonProperty("failure_code") String failureCode,
      @com.fasterxml.jackson.annotation.JsonProperty("created_at") Instant createdAt,
      @com.fasterxml.jackson.annotation.JsonProperty("captured_at") Instant capturedAt) {}

  public record RefundView(
      UUID id,
      @com.fasterxml.jackson.annotation.JsonProperty("payment_id") UUID paymentId,
      String reason,
      @com.fasterxml.jackson.annotation.JsonProperty("amount_minor") long amountMinor,
      @com.fasterxml.jackson.annotation.JsonProperty("expert_reversal_minor")
          long expertReversalMinor,
      String currency,
      String status,
      @com.fasterxml.jackson.annotation.JsonProperty("created_at") Instant createdAt) {}
}
