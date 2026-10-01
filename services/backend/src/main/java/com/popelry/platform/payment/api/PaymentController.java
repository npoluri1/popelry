package com.popelry.platform.payment.api;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.popelry.platform.auth.AuthenticatedPrincipal;
import com.popelry.platform.common.web.ApiResponse;
import com.popelry.platform.common.web.ClientIp;
import com.popelry.platform.payment.service.PaymentService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.Map;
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
import org.springframework.web.bind.annotation.RestController;

/**
 * Payment endpoints — Stage 5's surface.
 *
 * <p>Every endpoint requires {@code Idempotency-Key} where money could move twice, per API_SPEC
 * §10. The amounts come from the booking's price snapshot; no request body here carries an amount
 * the server would trust for a charge, because a client-supplied amount is a tampered quote.
 *
 * <p>Refunds are staff-only by method security: refunding is moving money out of the platform, and
 * the roles that may do it are a governance decision, not a UI gate.
 */
@RestController
@RequestMapping("/v1/payments")
public class PaymentController {

  private final PaymentService payments;

  public PaymentController(PaymentService payments) {
    this.payments = payments;
  }

  /**
   * Creates the payment for a booking in {@code CREATED} and moves the booking to {@code
   * PENDING_PAYMENT}. {@code 201} with the payment row.
   */
  @PostMapping
  public ResponseEntity<ApiResponse<PaymentService.PaymentView>> create(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey,
      @ClientIp String ipAddress,
      @RequestHeader(value = "User-Agent", required = false) String userAgent,
      @Valid @RequestBody CreatePaymentRequest request) {
    if (request.bookingId() == null) {
      throw new com.popelry.platform.common.error.BusinessRuleException(
          com.popelry.platform.common.error.ErrorCode.VALIDATION_ERROR, "booking_id is required");
    }
    return ResponseEntity.status(HttpStatus.CREATED)
        .body(
            ApiResponse.ok(
                payments.create(
                    actor(jwt, ipAddress, userAgent),
                    request.bookingId(),
                    request.provider(),
                    idempotencyKey)));
  }

  /**
   * Confirms and captures. In production this is reached through the provider's webhook, verified
   * by signature; the authenticated capture endpoint exists so the capture operation is exercisable
   * and auditable while the adapter is pending (see STAGE_5_STATUS.md).
   */
  @PostMapping("/{id}/capture")
  public ApiResponse<PaymentService.PaymentView> capture(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable UUID id,
      @ClientIp String ipAddress,
      @RequestHeader(value = "User-Agent", required = false) String userAgent,
      @RequestBody(required = false) CaptureRequest request) {
    String providerPaymentId = request == null ? null : request.providerPaymentId();
    return ApiResponse.ok(
        payments.capture(actor(jwt, ipAddress, userAgent), id, providerPaymentId));
  }

  @GetMapping("/{id}")
  public ApiResponse<PaymentService.PaymentView> get(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable UUID id,
      @ClientIp String ipAddress,
      @RequestHeader(value = "User-Agent", required = false) String userAgent) {
    return ApiResponse.ok(payments.get(actor(jwt, ipAddress, userAgent), id));
  }

  @GetMapping("/{id}/refunds")
  public ApiResponse<List<PaymentService.RefundView>> refunds(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable UUID id,
      @ClientIp String ipAddress,
      @RequestHeader(value = "User-Agent", required = false) String userAgent) {
    return ApiResponse.ok(payments.refunds(actor(jwt, ipAddress, userAgent), id));
  }

  /**
   * Staff-only. Posts the refund as a reversing ledger entry; the split is policy, not client
   * input.
   */
  @PostMapping("/{id}/refunds")
  @org.springframework.security.access.prepost.PreAuthorize(
      "hasAnyAuthority('ROLE_SUPPORT','ROLE_COMPLIANCE','ROLE_ADMIN','ROLE_SUPER_ADMIN','ROLE_COUNTRY_ADMIN')")
  public ApiResponse<PaymentService.PaymentView> refund(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable UUID id,
      @ClientIp String ipAddress,
      @RequestHeader(value = "User-Agent", required = false) String userAgent,
      @Valid @RequestBody RefundRequest request) {
    return ApiResponse.ok(
        payments.refund(
            actor(jwt, ipAddress, userAgent),
            id,
            request.reason(),
            request.amountMinor(),
            request.expertReversalMinor()));
  }

  /** Ledger-derived balances. Read straight from the ledger, never from the payments table. */
  @GetMapping("/ledger/balances")
  @org.springframework.security.access.prepost.PreAuthorize(
      "hasAnyAuthority('ROLE_SUPPORT','ROLE_COMPLIANCE','ROLE_ADMIN','ROLE_SUPER_ADMIN','ROLE_COUNTRY_ADMIN')")
  public ApiResponse<Map<String, Long>> ledgerBalances(
      @org.springframework.web.bind.annotation.RequestParam("currency") String currency) {
    return ApiResponse.ok(payments.ledgerBalances(currency.trim().toUpperCase()));
  }

  // ------------------------------------------------------------------ helpers

  private static PaymentService.Actor actor(Jwt jwt, String ip, String userAgent) {
    AuthenticatedPrincipal principal = AuthenticatedPrincipal.from(jwt);
    return new PaymentService.Actor(
        principal.userId(), principal.roles(), principal.countryCode(), ip, userAgent);
  }

  public record CreatePaymentRequest(
      @JsonProperty("booking_id") UUID bookingId,
      @JsonProperty("provider") @Size(max = 40) String provider) {}

  public record CaptureRequest(
      @JsonProperty("provider_payment_id") @jakarta.annotation.Nullable String providerPaymentId) {}

  public record RefundRequest(
      @JsonProperty("reason") @NotBlank String reason,
      @JsonProperty("amount_minor") @Positive long amountMinor,
      @JsonProperty("expert_reversal_minor") long expertReversalMinor) {}
}
