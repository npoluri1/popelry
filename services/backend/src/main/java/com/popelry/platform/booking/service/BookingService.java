package com.popelry.platform.booking.service;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.popelry.platform.booking.domain.BookingState;
import com.popelry.platform.booking.domain.BookingStateMachine;
import com.popelry.platform.booking.repository.BookingRepository;
import com.popelry.platform.booking.repository.BookingRepository.BookingRow;
import com.popelry.platform.catalog.repository.CatalogRepository;
import com.popelry.platform.common.audit.AuditRepository;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import com.popelry.platform.consultation.service.ConsultationMeter;
import com.popelry.platform.expert.repository.ExpertRepository;
import com.popelry.platform.expert.service.ExpertAvailabilityService;
import com.popelry.platform.payment.service.ExpertPriceResolver;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Booking lifecycle — Stage 4.
 *
 * <p>The rule this class exists to hold is non-negotiable rule 1: <b>server decides, client
 * requests.</b> A client may ask for a transition; it can never assert one. No endpoint accepts a
 * client-supplied state, and {@link BookingStateMachine} is the only allow-map.
 *
 * <p>Three properties worth stating because they are the ones that go wrong:
 *
 * <ol>
 *   <li><b>Creation is idempotent on a required key.</b> Mobile clients retry on flaky networks. A
 *       retry with the same key returns the original booking; it never creates a second one. The
 *       unique index on {@code idempotency_key} is the backstop, the pre-read is the fast path.
 *   <li><b>State changes are compare-and-set.</b> The read, the legality check and the write happen
 *       against the same expected state; a lost race is a {@code 409}, not a silent overwrite.
 *   <li><b>Every transition is audited.</b> Actor, before, after, reason, IP and user agent are
 *       written to the append-only {@code audit_logs}. A missing audit row is a compliance gap, so
 *       the write is attempted on every path that changes state.
 * </ol>
 */
@Service
public class BookingService {

  private static final Logger log = LoggerFactory.getLogger(BookingService.class);

  private static final Set<String> CONSULTATION_TYPES =
      Set.of("CHAT", "AUDIO", "VIDEO", "SCHEDULED", "PROJECT");

  private static final Set<String> STAFF_ROLES =
      Set.of("SUPPORT", "COMPLIANCE", "ADMIN", "SUPER_ADMIN", "COUNTRY_ADMIN");

  /** Bounds a stuck session so metering cannot bill an unbounded duration. */
  private static final Duration MAX_BILLABLE = Duration.ofHours(8);

  private final BookingRepository bookings;
  private final ExpertRepository experts;
  private final CatalogRepository catalog;
  private final BookingStateMachine stateMachine;
  private final AuditRepository audit;
  private final ObjectMapper objectMapper;
  private final ExpertAvailabilityService availability;

  public BookingService(
      BookingRepository bookings,
      ExpertRepository experts,
      CatalogRepository catalog,
      BookingStateMachine stateMachine,
      AuditRepository audit,
      ObjectMapper objectMapper,
      ExpertAvailabilityService availability) {
    this.bookings = bookings;
    this.experts = experts;
    this.catalog = catalog;
    this.stateMachine = stateMachine;
    this.audit = audit;
    this.objectMapper = objectMapper;
    this.availability = availability;
  }

  // ------------------------------------------------------------------- create

  /**
   * Creates a booking in {@code CREATED}.
   *
   * <p>The {@code Idempotency-Key} header is required (API_SPEC §9). A replay returns the booking
   * that key already produced; a key reused against a different payload is the same key by
   * definition, and returning the original is the safe answer — the alternative is a second booking
   * for one intent.
   */
  @Transactional
  public BookingView create(Actor actor, CreateCommand command, String idempotencyKey) {
    if (idempotencyKey == null || idempotencyKey.isBlank()) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR, "Idempotency-Key header is required to create a booking");
    }
    if (command.expertId() == null) {
      throw new BusinessRuleException(ErrorCode.VALIDATION_ERROR, "expert_id is required");
    }
    if (command.categoryId() == null) {
      throw new BusinessRuleException(ErrorCode.VALIDATION_ERROR, "category_id is required");
    }

    var replay = bookings.findByIdempotencyKey(idempotencyKey);
    if (replay.isPresent()) {
      return view(replay.get());
    }

    ExpertRepository.ExpertRow expert =
        experts
            .findById(command.expertId())
            .orElseThrow(
                () ->
                    new BusinessRuleException(
                        ErrorCode.NOT_FOUND,
                        "That expert does not exist",
                        Map.of("expert_id", command.expertId().toString())));

    // A booking is against a verified, published, active professional. Anything less is either a
    // draft the customer should not be able to reach, or a suspension we must not book around.
    if (!"ACTIVE".equals(expert.status())
        || !"VERIFIED".equals(expert.verificationStatus())
        || !expert.published()) {
      throw new BusinessRuleException(
          ErrorCode.EXPERT_NOT_VERIFIED,
          "That expert is not available for booking",
          Map.of("expert_id", expert.id().toString()));
    }

    String country = command.countryCode() == null ? expert.countryCode() : command.countryCode();
    if (expert.countryCode() != null && !expert.countryCode().equalsIgnoreCase(country)) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "This expert operates in a different market",
          Map.of("expert_country", expert.countryCode(), "requested", country));
    }

    String consultationType = normaliseType(command.consultationType());
    String pricingModel =
        ExpertPriceResolver.resolveModel(expert, command.pricingModel(), consultationType);
    long unitPrice = ExpertPriceResolver.unitPrice(expert, pricingModel);

    if (command.scheduledStart() != null && command.scheduledStart().isBefore(Instant.now())) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR, "scheduled_start must be in the future");
    }
    if ("SCHEDULED".equals(consultationType) && command.scheduledStart() == null) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR, "scheduled_start is required for a scheduled consultation");
    }

    // A scheduled consultation may only be placed inside a window the expert actually offered.
    // Without this the engine could promise a customer a time the expert never agreed to, and the
    // failure would surface as a no-show rather than a refused booking. Enforced at creation
    // because that is the earliest point at which the promise is made — and the slot is priced
    // before payment, so a booking that cannot be honoured must not reach the charge.
    if ("SCHEDULED".equals(consultationType)
        && !availability.isBookableAt(expert.id(), command.scheduledStart())) {
      throw new BusinessRuleException(
          ErrorCode.SLOT_UNAVAILABLE,
          "The expert has no availability covering that time",
          Map.of(
              "expert_id", expert.id().toString(),
              "scheduled_start", command.scheduledStart().toString()));
    }

    // The category must exist. A booking against a category the catalogue dropped is a booking
    // nothing can be matched against later.
    catalog
        .category(command.categoryId())
        .orElseThrow(
            () -> new BusinessRuleException(ErrorCode.VALIDATION_ERROR, "Unknown category_id"));

    String snapshot =
        writeJson(
            snapshot(
                expert, consultationType, pricingModel, unitPrice, command.categoryId(), country));

    UUID id =
        bookings.insert(
            actor.userId(),
            expert.id(),
            command.categoryId(),
            command.subcategoryId(),
            command.serviceId(),
            consultationType,
            pricingModel,
            command.scheduledStart(),
            snapshot,
            command.aiSessionId(),
            idempotencyKey);

    audit(actor, "BOOKING_CREATED", id, null, Map.of("state", BookingState.CREATED.name()), null);

    return get(actor, id);
  }

  // -------------------------------------------------------------------- read

  @Transactional(readOnly = true)
  public BookingView get(Actor actor, UUID bookingId) {
    BookingRow row = loadOrThrow(bookingId);
    if (!canRead(actor, row)) {
      throw new BusinessRuleException(
          ErrorCode.FORBIDDEN,
          "You do not have access to this booking",
          Map.of("booking_id", bookingId.toString()));
    }
    return view(row);
  }

  @Transactional(readOnly = true)
  public List<BookingView> list(Actor actor, String role, String state, int limit) {
    String normalised = role == null ? "customer" : role.trim().toLowerCase(Locale.ROOT);
    List<BookingRow> rows =
        "expert".equals(normalised)
            ? bookings.listForExpertUser(actor.userId(), state, limit)
            : bookings.listForCustomer(actor.userId(), state, limit);
    return rows.stream()
        .map(row -> BookingView.of(row, stateMachine, parseSnapshot(row), null))
        .toList();
  }

  /** One booking with its consultation attached, when one exists. */
  private BookingView view(BookingRow row) {
    var consultation =
        bookings
            .consultationFor(row.id())
            .map(
                c ->
                    new ConsultationView(
                        c.id(),
                        c.channel(),
                        c.startedAtServer(),
                        c.endedAtServer(),
                        c.meteredSeconds(),
                        c.endedBy()))
            .orElse(null);
    return BookingView.of(row, stateMachine, parseSnapshot(row), consultation);
  }

  // -------------------------------------------------------------- transitions

  /**
   * Customer starts payment. Server-driven from here: {@code CREATED → PENDING_PAYMENT}. Stage 5's
   * payment creation calls this rather than writing state itself.
   */
  @Transactional
  public BookingView requestPayment(Actor actor, UUID bookingId) {
    BookingRow row = requireCustomer(actor, loadOrThrow(bookingId));
    return transition(actor, row, BookingState.PENDING_PAYMENT, null, null);
  }

  /**
   * Payment confirmed. {@code PENDING_PAYMENT → PAID}.
   *
   * <p>System-driven, not customer-driven: it is called by the payment webhook (Stage 5) or, until
   * that exists, the local-only dev seam. A customer must never be able to declare themselves paid.
   */
  @Transactional
  public BookingView markPaid(Actor actor, UUID bookingId) {
    BookingRow row = loadOrThrow(bookingId);
    return transition(actor, row, BookingState.PAID, null, null);
  }

  /** Expert accepts. {@code PAID → CONFIRMED}, stamping {@code accepted_at}. */
  @Transactional
  public BookingView accept(Actor actor, UUID bookingId) {
    BookingRow row = requireExpert(actor, loadOrThrow(bookingId));
    return transition(actor, row, BookingState.CONFIRMED, Instant.now(), null);
  }

  /**
   * Starts the consultation. {@code CONFIRMED → IN_PROGRESS}.
   *
   * <p>Creates the {@code consultations} row with {@code started_at_server} set once. That
   * timestamp is the billing authority; the client timer is display-only.
   */
  @Transactional
  public BookingView start(Actor actor, UUID bookingId) {
    BookingRow row = requireParticipant(actor, loadOrThrow(bookingId));
    transition(actor, row, BookingState.IN_PROGRESS, null, Instant.now());
    if (bookings.consultationFor(bookingId).isEmpty()) {
      bookings.insertConsultation(bookingId, consultationChannel(row), Instant.now());
    }
    // Re-read so the response carries the consultation row created above.
    return get(actor, bookingId);
  }

  /**
   * Completes the consultation. {@code IN_PROGRESS → COMPLETED}.
   *
   * <p>Metered seconds are computed from server timestamps. A client-submitted duration is not
   * read, let alone trusted ({@link ConsultationMeter}).
   */
  @Transactional
  public BookingView complete(Actor actor, UUID bookingId) {
    BookingRow row = requireParticipant(actor, loadOrThrow(bookingId));
    BookingView completed = transition(actor, row, BookingState.COMPLETED, null, Instant.now());

    var consultation = bookings.consultationFor(bookingId).orElse(null);
    if (consultation != null && consultation.endedAtServer() == null) {
      Instant endedAt = Instant.now();
      Instant startedAt =
          consultation.startedAtServer() == null ? endedAt : consultation.startedAtServer();
      long metered = ConsultationMeter.meteredSeconds(startedAt, endedAt, MAX_BILLABLE);
      // `ended_by` names the side, not a user id. It is a short enum in the schema because the
      // question it answers in a dispute is "who hung up", and a UUID answers nothing a support
      // agent can read.
      bookings.endConsultation(consultation.id(), endedAt, metered, endedBy(row, actor));
      return get(actor, bookingId);
    }
    return completed;
  }

  private static String endedBy(BookingRow row, Actor actor) {
    if (actor.userId() == null) {
      return "SYSTEM";
    }
    if (actor.userId().equals(row.customerId())) {
      return "CUSTOMER";
    }
    if (actor.userId().equals(row.expertUserId())) {
      return "EXPERT";
    }
    return "SYSTEM";
  }

  /**
   * Either participant cancels. Refund eligibility is decided per policy, never by the client.
   *
   * <p>The side that cancelled is derived from the caller's identity rather than accepted from the
   * body: it determines how the cancellation reads in a dispute, so a client must not choose it.
   */
  @Transactional
  public BookingView cancel(Actor actor, UUID bookingId, String reason) {
    BookingRow row = requireParticipant(actor, loadOrThrow(bookingId));
    String cancelledBy = actor.userId().equals(row.customerId()) ? "CUSTOMER" : "EXPERT";
    return transition(actor, row, BookingState.CANCELLED, null, null, reason, cancelledBy);
  }

  /** Expert marks a no-show. Requires justification, because it triggers the dispute flow. */
  @Transactional
  public BookingView noShow(Actor actor, UUID bookingId, String reason) {
    BookingRow row = requireExpert(actor, loadOrThrow(bookingId));
    if (reason == null || reason.isBlank()) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR, "A reason is required to record a no-show");
    }
    return transition(actor, row, BookingState.NO_SHOW, null, null, reason, "EXPERT");
  }

  /**
   * Marks the booking refunded. Called by the payment layer after a refund posts to the ledger —
   * not reachable from any client endpoint, because a client must never be able to declare money
   * returned.
   */
  @Transactional
  public BookingView transitionToRefunded(Actor actor, UUID bookingId) {
    BookingRow row = loadOrThrow(bookingId);
    return transition(actor, row, BookingState.REFUNDED, null, null, "refund posted", "SYSTEM");
  }

  // ------------------------------------------------------------- transition core

  private BookingView transition(
      Actor actor, BookingRow row, BookingState target, Instant acceptedAt, Instant startedAt) {
    return transition(actor, row, target, acceptedAt, startedAt, null, null);
  }

  /**
   * The single write path for {@code bookings.state}.
   *
   * <p>Order matters: refuse an illegal transition with a nameable code ({@code
   * INVALID_STATE_TRANSITION}), then attempt the compare-and-set and refuse a lost race with {@code
   * CONCURRENT_MODIFICATION}. The first is a client bug; the second is a race. They are different
   * answers.
   */
  private BookingView transition(
      Actor actor,
      BookingRow row,
      BookingState target,
      Instant acceptedAt,
      Instant startedAt,
      String reason,
      String cancelledBy) {
    BookingState from = row.stateEnum();
    stateMachine.assertTransition(from, target);

    int updated =
        bookings.transition(
            row.id(), from, target, acceptedAt, startedAt, endedAtFor(target, startedAt));
    if (updated != 1) {
      throw new BusinessRuleException(
          ErrorCode.CONCURRENT_MODIFICATION,
          "This booking changed while you were acting on it",
          Map.of("booking_id", row.id().toString(), "expected_state", from.name()));
    }

    Map<String, Object> after = new LinkedHashMap<>();
    after.put("state", target.name());
    if (cancelledBy != null) {
      after.put("cancelled_by", cancelledBy);
    }
    audit(actor, "BOOKING_STATE_CHANGED", row.id(), Map.of("state", from.name()), after, reason);

    // Re-read and render without a second authorization pass: the caller authorized above, and a
    // system-driven transition (payment confirmation) legitimately has no participant to check.
    return view(loadOrThrow(row.id()));
  }

  private static Instant endedAtFor(BookingState target, Instant startedAt) {
    // `startedAt` is only non-null on start; completion sets the end via the consultation update.
    return target == BookingState.COMPLETED ? Instant.now() : null;
  }

  // ------------------------------------------------------------ authorization

  private BookingRow loadOrThrow(UUID bookingId) {
    return bookings
        .findById(bookingId)
        .orElseThrow(
            () ->
                new BusinessRuleException(
                    ErrorCode.NOT_FOUND,
                    "Booking not found",
                    Map.of("booking_id", bookingId.toString())));
  }

  private boolean canRead(Actor actor, BookingRow row) {
    if (row.involves(actor.userId())) {
      return true;
    }
    return actor.roles().stream().anyMatch(STAFF_ROLES::contains);
  }

  private BookingRow requireParticipant(Actor actor, BookingRow row) {
    if (!row.involves(actor.userId())) {
      throw forbidden(row);
    }
    return row;
  }

  private BookingRow requireCustomer(Actor actor, BookingRow row) {
    if (!actor.userId().equals(row.customerId())) {
      throw forbidden(row);
    }
    return row;
  }

  private BookingRow requireExpert(Actor actor, BookingRow row) {
    if (!actor.userId().equals(row.expertUserId())) {
      throw forbidden(row);
    }
    return row;
  }

  private static BusinessRuleException forbidden(BookingRow row) {
    return new BusinessRuleException(
        ErrorCode.FORBIDDEN,
        "You do not have access to this booking",
        Map.of("booking_id", row.id().toString()));
  }

  // ----------------------------------------------------------------- pricing

  private static String normaliseType(String consultationType) {
    String value =
        consultationType == null ? "CHAT" : consultationType.trim().toUpperCase(Locale.ROOT);
    if (!CONSULTATION_TYPES.contains(value)) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "consultation_type must be one of " + CONSULTATION_TYPES,
          Map.of("consultation_type", consultationType));
    }
    return value;
  }

  // Pricing model and unit price live in ExpertPriceResolver so the estimator
  // (E1) and the booking that follows it cannot disagree. See that class.

  private Map<String, Object> snapshot(
      ExpertRepository.ExpertRow expert,
      String consultationType,
      String pricingModel,
      long unitPrice,
      UUID categoryId,
      String country) {
    Map<String, Object> snapshot = new LinkedHashMap<>();
    snapshot.put("pricing_model", pricingModel);
    snapshot.put("unit_price_minor", unitPrice);
    snapshot.put("price_per_minute_minor", expert.pricePerMinuteMinor());
    snapshot.put("fixed_price_minor", expert.fixedPriceMinor());
    snapshot.put("currency", expert.currency());
    snapshot.put("expert_id", expert.id().toString());
    snapshot.put("category_id", categoryId.toString());
    snapshot.put("consultation_type", consultationType);
    snapshot.put("country_code", country);
    snapshot.put("captured_at", Instant.now().toString());
    // Stage 5 replaces the source with the pricing engine; until then the expert's own rate is the
    // price, and the snapshot says so rather than implying a commission was applied.
    snapshot.put("source", "expert_pricing");
    return snapshot;
  }

  private static String consultationChannel(BookingRow row) {
    return switch (row.consultationType()) {
      case "AUDIO" -> "AUDIO";
      case "VIDEO" -> "VIDEO";
      default -> "CHAT";
    };
  }

  // ------------------------------------------------------------------- audit

  private void audit(
      Actor actor,
      String action,
      UUID resourceId,
      Map<String, Object> before,
      Map<String, Object> after,
      String reason) {
    try {
      audit.record(
          actor.userId(),
          primaryRole(actor),
          action,
          "booking",
          resourceId,
          before == null ? null : writeJson(before),
          writeJson(after),
          reason,
          actor.ipAddress(),
          actor.userAgent(),
          actor.countryCode());
    } catch (RuntimeException auditFailed) {
      // Never fail the request because the audit row could not be written; alert instead. A booking
      // that happened without a record is a gap; a booking refused because logging failed is a
      // customer who could not get help.
      log.error("could not write audit row action={} booking={}", action, resourceId, auditFailed);
    }
  }

  private static String primaryRole(Actor actor) {
    return actor.roles().stream().findFirst().orElse("CUSTOMER");
  }

  // ------------------------------------------------------------------ helpers

  private String writeJson(Object value) {
    try {
      return objectMapper.writeValueAsString(value);
    } catch (com.fasterxml.jackson.core.JsonProcessingException e) {
      throw new IllegalStateException("Could not serialise booking snapshot", e);
    }
  }

  private JsonNode parseSnapshot(BookingRow row) {
    try {
      return row.priceSnapshotJson() == null
          ? objectMapper.createObjectNode()
          : objectMapper.readTree(row.priceSnapshotJson());
    } catch (com.fasterxml.jackson.core.JsonProcessingException e) {
      // Stored JSON we cannot parse is a data problem, not a client problem. Return an empty node
      // so
      // the booking is still visible and the defect is visible in logs rather than in a 500.
      log.error("booking {} has an unparseable price snapshot", row.id(), e);
      return objectMapper.createObjectNode();
    }
  }

  // -------------------------------------------------------------------- types

  /** The caller. Roles and country come from the verified token, never from the request body. */
  public record Actor(
      UUID userId, List<String> roles, String countryCode, String ipAddress, String userAgent) {}

  public record CreateCommand(
      UUID expertId,
      String consultationType,
      Instant scheduledStart,
      String pricingModel,
      UUID categoryId,
      UUID subcategoryId,
      UUID serviceId,
      String problemDescription,
      UUID aiSessionId,
      String countryCode) {}

  public record BookingView(
      UUID id,
      @JsonProperty("customer_id") UUID customerId,
      @JsonProperty("expert_id") UUID expertId,
      @JsonProperty("category_id") UUID categoryId,
      @JsonProperty("subcategory_id") UUID subcategoryId,
      @JsonProperty("service_id") UUID serviceId,
      String state,
      @JsonProperty("consultation_type") String consultationType,
      @JsonProperty("pricing_model_applied") String pricingModelApplied,
      @JsonProperty("scheduled_start") Instant scheduledStart,
      @JsonProperty("accepted_at") Instant acceptedAt,
      @JsonProperty("started_at") Instant startedAt,
      @JsonProperty("ended_at") Instant endedAt,
      @JsonProperty("price_snapshot") JsonNode priceSnapshot,
      @JsonProperty("ai_session_id") UUID aiSessionId,
      String currency,
      @JsonProperty("country_code") String countryCode,
      @JsonProperty("allowed_next_states") List<String> allowedNextStates,
      @JsonProperty("consultation") ConsultationView consultation,
      @JsonProperty("created_at") Instant createdAt,
      @JsonProperty("updated_at") Instant updatedAt) {

    static BookingView of(
        BookingRow row,
        BookingStateMachine machine,
        JsonNode snapshot,
        ConsultationView consultation) {
      BookingState state = row.stateEnum();
      List<String> next = machine.allowedFrom(state).stream().map(Enum::name).sorted().toList();
      return new BookingView(
          row.id(),
          row.customerId(),
          row.expertId(),
          row.categoryId(),
          row.subcategoryId(),
          row.serviceId(),
          state.name(),
          row.consultationType(),
          row.pricingModelApplied(),
          row.scheduledStart(),
          row.acceptedAt(),
          row.startedAt(),
          row.endedAt(),
          snapshot,
          row.aiSessionId(),
          row.currency(),
          row.countryCode(),
          next,
          consultation,
          row.createdAt(),
          row.updatedAt());
    }
  }

  public record ConsultationView(
      UUID id,
      String channel,
      @JsonProperty("started_at_server") Instant startedAtServer,
      @JsonProperty("ended_at_server") Instant endedAtServer,
      @JsonProperty("metered_seconds") long meteredSeconds,
      @JsonProperty("ended_by") String endedBy) {}
}
