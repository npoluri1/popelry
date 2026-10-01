package com.popelry.platform.refund.api;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.popelry.platform.auth.AuthenticatedPrincipal;
import com.popelry.platform.booking.service.BookingService;
import com.popelry.platform.common.web.ApiResponse;
import com.popelry.platform.common.web.ClientIp;
import com.popelry.platform.refund.service.RefundRequestService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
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
 * Refund requests — Stage 8, item D3.
 *
 * <p>The customer's surface (file, list their own) is authenticated as themselves. The queue and the
 * decision are staff-only by method security, matching the Stage 5 refund endpoint — approving a
 * refund is moving money out of the platform, and the roles that may do it are a governance
 * decision, not a UI gate.
 */
@RestController
@RequestMapping("/v1")
public class RefundRequestController {

  private final RefundRequestService refunds;

  public RefundRequestController(RefundRequestService refunds) {
    this.refunds = refunds;
  }

  /** A customer files a refund request for their own booking. */
  @PostMapping("/bookings/{bookingId}/refund-requests")
  public ResponseEntity<ApiResponse<RefundRequestService.RefundRequestView>> request(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable UUID bookingId,
      @ClientIp String ipAddress,
      @RequestHeader(value = "User-Agent", required = false) String userAgent,
      @Valid @RequestBody CreateRefundRequest request) {
    RefundRequestService.RefundRequestView created =
        refunds.request(
            actor(jwt, ipAddress, userAgent),
            bookingId,
            request.reason(),
            request.description(),
            request.amountMinor());
    return ResponseEntity.status(HttpStatus.CREATED).body(ApiResponse.ok(created));
  }

  @GetMapping("/refunds/mine")
  public ApiResponse<List<RefundRequestService.RefundRequestView>> mine(
      @AuthenticationPrincipal Jwt jwt,
      @ClientIp String ipAddress,
      @RequestHeader(value = "User-Agent", required = false) String userAgent) {
    return ApiResponse.ok(refunds.listMine(actor(jwt, ipAddress, userAgent)));
  }

  /** The staff approval queue, newest states first. Optionally filtered by {@code state}. */
  @GetMapping("/admin/refund-requests")
  @PreAuthorize(
      "hasAnyAuthority('ROLE_SUPPORT','ROLE_COMPLIANCE','ROLE_ADMIN','ROLE_SUPER_ADMIN','ROLE_COUNTRY_ADMIN')")
  public ApiResponse<List<RefundRequestService.RefundRequestView>> queue(
      @RequestParam(name = "state", required = false) String state) {
    return ApiResponse.ok(refunds.queue(state));
  }

  /** Approve (posts the refund) or reject. Staff-only. */
  @PostMapping("/admin/refund-requests/{id}/decision")
  @PreAuthorize(
      "hasAnyAuthority('ROLE_SUPPORT','ROLE_COMPLIANCE','ROLE_ADMIN','ROLE_SUPER_ADMIN','ROLE_COUNTRY_ADMIN')")
  public ApiResponse<RefundRequestService.RefundRequestView> decide(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable UUID id,
      @ClientIp String ipAddress,
      @RequestHeader(value = "User-Agent", required = false) String userAgent,
      @Valid @RequestBody DecisionRequest request) {
    return ApiResponse.ok(
        refunds.decide(actor(jwt, ipAddress, userAgent), id, request.approve(), request.notes()));
  }

  // ------------------------------------------------------------------ helpers

  private static BookingService.Actor actor(Jwt jwt, String ip, String userAgent) {
    AuthenticatedPrincipal principal = AuthenticatedPrincipal.from(jwt);
    return new BookingService.Actor(
        principal.userId(), principal.roles(), principal.countryCode(), ip, userAgent);
  }

  public record CreateRefundRequest(
      @NotBlank @Size(max = 60) String reason,
      @Size(max = 2000) String description,
      @JsonProperty("amount_minor") Long amountMinor) {}

  public record DecisionRequest(boolean approve, @Size(max = 2000) String notes) {}
}
