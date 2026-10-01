package com.popelry.platform.booking.api;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.popelry.platform.auth.AuthenticatedPrincipal;
import com.popelry.platform.booking.service.BookingService;
import com.popelry.platform.common.ratelimit.RateLimitService;
import com.popelry.platform.common.web.ApiResponse;
import com.popelry.platform.common.web.ClientIp;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Booking lifecycle over HTTP — Stage 4's surface.
 *
 * <p>Every endpoint here is authenticated (nothing is added to {@code SecurityConfig}'s
 * allow-lists), and every state change is a request the server may refuse. The client sends
 * <em>intent</em> — "accept this", "cancel this" — and the response tells it what actually
 * happened. There is no endpoint that accepts a target state, because accepting one would let a
 * client assert a lifecycle.
 *
 * <p>{@code POST /v1/bookings} requires {@code Idempotency-Key}. Mobile clients retry; without the
 * key, every retry is a second booking and a second charge once Stage 5 lands.
 */
@RestController
@RequestMapping("/v1/bookings")
public class BookingController {

  private final BookingService bookings;
  private final RateLimitService rateLimits;

  public BookingController(BookingService bookings, RateLimitService rateLimits) {
    this.bookings = bookings;
    this.rateLimits = rateLimits;
  }

  /** Creates a booking in {@code CREATED}. {@code 201} with the booking and its price snapshot. */
  @PostMapping
  public ResponseEntity<ApiResponse<BookingService.BookingView>> create(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey,
      @ClientIp String ipAddress,
      @RequestHeader(value = "User-Agent", required = false) String userAgent,
      @Valid @RequestBody CreateBookingRequest request) {
    // The market is taken from the token, not the body: a customer registered in one market must
    // not
    // be able to book supply in another by editing a field.
    AuthenticatedPrincipal principal = AuthenticatedPrincipal.from(jwt);
    // Abuse control on the one endpoint that creates a money-path record. Idempotency already
    // stops a retry double-charging; this stops a script creating bookings in the first place.
    rateLimits.enforceBooking(principal.userId());
    BookingService.CreateCommand command =
        new BookingService.CreateCommand(
            request.expertId(),
            request.consultationType(),
            request.scheduledStart(),
            request.pricingModel(),
            request.categoryId(),
            request.subcategoryId(),
            request.serviceId(),
            request.problemDescription(),
            request.aiSessionId(),
            principal.countryCode());

    BookingService.BookingView created =
        bookings.create(actor(principal, ipAddress, userAgent), command, idempotencyKey);
    return ResponseEntity.status(HttpStatus.CREATED).body(ApiResponse.ok(created));
  }

  /**
   * The caller's bookings.
   *
   * @param role {@code customer} (default) or {@code expert} — whose side of the relationship to
   *     list. It selects the query, not a permission: both sides still resolve to the caller's own
   *     identity.
   */
  @GetMapping
  public ApiResponse<List<BookingService.BookingView>> list(
      @AuthenticationPrincipal Jwt jwt,
      @RequestParam(required = false) String role,
      @RequestParam(required = false) String state,
      @RequestParam(defaultValue = "20") int limit,
      @ClientIp String ipAddress,
      @RequestHeader(value = "User-Agent", required = false) String userAgent) {
    return ApiResponse.ok(
        bookings.list(
            actor(AuthenticatedPrincipal.from(jwt), ipAddress, userAgent), role, state, limit));
  }

  @GetMapping("/{id}")
  public ApiResponse<BookingService.BookingView> get(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable UUID id,
      @ClientIp String ipAddress,
      @RequestHeader(value = "User-Agent", required = false) String userAgent) {
    return ApiResponse.ok(
        bookings.get(actor(AuthenticatedPrincipal.from(jwt), ipAddress, userAgent), id));
  }

  /**
   * Customer initiates payment. {@code CREATED → PENDING_PAYMENT}.
   *
   * <p>This is the Stage 4 seam. Stage 5's payment creation will call the service directly from the
   * payment flow; the endpoint exists so the booking lifecycle is exercisable end to end before
   * payments exist, and it remains the point at which the server — not the client — decides that a
   * booking is awaiting payment.
   */
  @PostMapping("/{id}/payment-intent")
  public ApiResponse<BookingService.BookingView> requestPayment(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable UUID id,
      @ClientIp String ipAddress,
      @RequestHeader(value = "User-Agent", required = false) String userAgent) {
    return ApiResponse.ok(
        bookings.requestPayment(actor(AuthenticatedPrincipal.from(jwt), ipAddress, userAgent), id));
  }

  /** Expert accepts. {@code PAID → CONFIRMED}. */
  @PostMapping("/{id}/accept")
  public ApiResponse<BookingService.BookingView> accept(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable UUID id,
      @ClientIp String ipAddress,
      @RequestHeader(value = "User-Agent", required = false) String userAgent) {
    return ApiResponse.ok(
        bookings.accept(actor(AuthenticatedPrincipal.from(jwt), ipAddress, userAgent), id));
  }

  /** Either participant starts the consultation. {@code CONFIRMED → IN_PROGRESS}. */
  @PostMapping("/{id}/start")
  public ApiResponse<BookingService.BookingView> start(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable UUID id,
      @ClientIp String ipAddress,
      @RequestHeader(value = "User-Agent", required = false) String userAgent) {
    return ApiResponse.ok(
        bookings.start(actor(AuthenticatedPrincipal.from(jwt), ipAddress, userAgent), id));
  }

  /** Either participant completes it. {@code IN_PROGRESS → COMPLETED}, metered from server time. */
  @PostMapping("/{id}/complete")
  public ApiResponse<BookingService.BookingView> complete(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable UUID id,
      @ClientIp String ipAddress,
      @RequestHeader(value = "User-Agent", required = false) String userAgent) {
    return ApiResponse.ok(
        bookings.complete(actor(AuthenticatedPrincipal.from(jwt), ipAddress, userAgent), id));
  }

  /**
   * Either participant cancels.
   *
   * <p>The client may supply a {@code by} label, but it is not trusted: the side that cancelled is
   * derived from the caller's identity, because it decides who this looks like in a dispute.
   */
  @PostMapping("/{id}/cancel")
  public ApiResponse<BookingService.BookingView> cancel(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable UUID id,
      @ClientIp String ipAddress,
      @RequestHeader(value = "User-Agent", required = false) String userAgent,
      @RequestBody(required = false) CancelRequest request) {
    AuthenticatedPrincipal principal = AuthenticatedPrincipal.from(jwt);
    String reason = request == null ? null : request.reason();
    return ApiResponse.ok(bookings.cancel(actor(principal, ipAddress, userAgent), id, reason));
  }

  /** Expert records a no-show. Requires justification; triggers the dispute flow. */
  @PostMapping("/{id}/no-show")
  public ApiResponse<BookingService.BookingView> noShow(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable UUID id,
      @ClientIp String ipAddress,
      @RequestHeader(value = "User-Agent", required = false) String userAgent,
      @Valid @RequestBody NoShowRequest request) {
    return ApiResponse.ok(
        bookings.noShow(
            actor(AuthenticatedPrincipal.from(jwt), ipAddress, userAgent), id, request.reason()));
  }

  // ------------------------------------------------------------------ helpers

  private static BookingService.Actor actor(
      AuthenticatedPrincipal principal, String ipAddress, String userAgent) {
    return new BookingService.Actor(
        principal.userId(), principal.roles(), principal.countryCode(), ipAddress, userAgent);
  }

  /** Wire shape from API_SPEC §9. Unknown fields are rejected by Jackson configuration. */
  public record CreateBookingRequest(
      @JsonProperty("expert_id") UUID expertId,
      @JsonProperty("consultation_type") @Size(max = 20) String consultationType,
      @JsonProperty("scheduled_start") Instant scheduledStart,
      @JsonProperty("pricing_model") @Size(max = 20) String pricingModel,
      @JsonProperty("category_id") UUID categoryId,
      @JsonProperty("subcategory_id") UUID subcategoryId,
      @JsonProperty("service_id") UUID serviceId,
      @JsonProperty("problem_description") @Size(max = 2000) String problemDescription,
      @JsonProperty("ai_session_id") UUID aiSessionId) {}

  public record CancelRequest(
      @JsonProperty("reason") @Size(max = 500) String reason,
      @JsonProperty("by") @Size(max = 20) String by) {}

  public record NoShowRequest(@JsonProperty("reason") @NotBlank @Size(max = 500) String reason) {}
}
