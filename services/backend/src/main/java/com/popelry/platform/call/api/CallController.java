package com.popelry.platform.call.api;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.popelry.platform.auth.AuthenticatedPrincipal;
import com.popelry.platform.booking.service.BookingService;
import com.popelry.platform.call.service.CallService;
import com.popelry.platform.common.web.ApiResponse;
import com.popelry.platform.common.web.ClientIp;
import jakarta.validation.constraints.Size;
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
 * Call sessions — Stage 7, items C3 and C4.
 *
 * <p>The client asks to start or end a call; it never supplies a timestamp, a duration or a state.
 * The end endpoint accepts a {@code client_reported_seconds} field so an older client is not
 * rejected, and the server ignores it — the billed duration is computed from server timestamps
 * alone. That is the whole of the deliberate-tampering guarantee.
 */
@RestController
@RequestMapping("/v1")
public class CallController {

  private final CallService calls;

  public CallController(CallService calls) {
    this.calls = calls;
  }

  /** Opens a call for a booking that is in progress. Returns the join token once. */
  @PostMapping("/bookings/{bookingId}/calls")
  public ResponseEntity<ApiResponse<CallService.CallView>> start(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable UUID bookingId,
      @ClientIp String ipAddress,
      @RequestHeader(value = "User-Agent", required = false) String userAgent,
      @RequestBody(required = false) StartCallRequest request) {
    String channel = request == null ? null : request.channel();
    return ResponseEntity.status(HttpStatus.CREATED)
        .body(ApiResponse.ok(calls.start(actor(jwt, ipAddress, userAgent), bookingId, channel)));
  }

  @GetMapping("/calls/{callId}")
  public ApiResponse<CallService.CallView> get(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable UUID callId,
      @ClientIp String ipAddress,
      @RequestHeader(value = "User-Agent", required = false) String userAgent) {
    return ApiResponse.ok(calls.get(actor(jwt, ipAddress, userAgent), callId));
  }

  /** Ends a call. Idempotent; the metered duration comes from server timestamps. */
  @PostMapping("/calls/{callId}/end")
  public ApiResponse<CallService.CallView> end(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable UUID callId,
      @ClientIp String ipAddress,
      @RequestHeader(value = "User-Agent", required = false) String userAgent,
      @RequestBody(required = false) EndCallRequest request) {
    Long clientReported = request == null ? null : request.clientReportedSeconds();
    return ApiResponse.ok(
        calls.end(actor(jwt, ipAddress, userAgent), callId, clientReported));
  }

  /** Checks a join token against this call. Returns {@code {valid}} rather than erroring. */
  @PostMapping("/calls/{callId}/validate")
  public ApiResponse<ValidateView> validate(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable UUID callId,
      @ClientIp String ipAddress,
      @RequestHeader(value = "User-Agent", required = false) String userAgent,
      @RequestBody ValidateRequest request) {
    boolean valid =
        calls.validateToken(actor(jwt, ipAddress, userAgent), callId, request.token());
    return ApiResponse.ok(new ValidateView(valid));
  }

  private static BookingService.Actor actor(
      Jwt jwt, String ipAddress, String userAgent) {
    AuthenticatedPrincipal principal = AuthenticatedPrincipal.from(jwt);
    return new BookingService.Actor(
        principal.userId(), principal.roles(), principal.countryCode(), ipAddress, userAgent);
  }

  public record StartCallRequest(@Size(max = 10) String channel) {}

  public record EndCallRequest(
      @JsonProperty("client_reported_seconds") Long clientReportedSeconds) {}

  public record ValidateRequest(@Size(max = 4096) String token) {}

  public record ValidateView(boolean valid) {}
}
