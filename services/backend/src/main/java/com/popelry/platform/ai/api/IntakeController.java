package com.popelry.platform.ai.api;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.popelry.platform.ai.IntakeService;
import com.popelry.platform.auth.AuthenticatedPrincipal;
import com.popelry.platform.common.ratelimit.RateLimitService;
import com.popelry.platform.common.web.ApiResponse;
import com.popelry.platform.common.web.ClientIp;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * The public intake endpoint.
 *
 * <p>This is the front door of the product: "tell us what you need" goes here, and what comes back
 * is a classified request and a ranked, explained list of experts who can help with it.
 *
 * <p><b>Anonymous access is deliberate.</b> The free AI tier exists to let someone with a problem
 * find out whether this platform can solve it before they create an account, and asking them to
 * register first converts a curiosity into a form abandonment. The cost of that decision is real
 * and is handled here — per-IP limiting for anonymous callers, per-user for authenticated ones —
 * rather than by pretending the endpoint is authenticated. The limit is enforced before the model
 * is called, so a refused request is never a paid one.
 *
 * <p>An emergency returns {@code 422 EMERGENCY_DETECTED} with the local emergency numbers in {@code
 * error.details.escalation}. It is a 4xx rather than a 200 with a flag because the normal flow is
 * genuinely not happening: there is no classification, no ranking and no expert, and a client that
 * treated it as success would render an empty expert list next to an ambulance number.
 */
@RestController
@RequestMapping("/v1/intake")
public class IntakeController {

  private final IntakeService intake;
  private final RateLimitService rateLimits;

  public IntakeController(IntakeService intake, RateLimitService rateLimits) {
    this.intake = intake;
    this.rateLimits = rateLimits;
  }

  @PostMapping
  public ApiResponse<IntakeService.IntakeView> intake(
      @AuthenticationPrincipal Jwt jwt,
      @ClientIp String ipAddress,
      @RequestBody IntakeRequest request) {
    // Anonymous callers are allowed, so the principal is optional rather than required. The session
    // row records a null user id, which is accurate: we do not know who asked.
    UUID userId = jwt == null ? null : AuthenticatedPrincipal.from(jwt).userId();

    // The abuse control that the anonymous-access decision in SecurityConfig defers to. It runs
    // before the model call, so a refused request costs nothing — a limiter placed after the model
    // call would still be billed for every request it refused.
    rateLimits.enforceIntake(userId, ipAddress);

    return ApiResponse.ok(
        intake.intake(
            userId, request.text(), request.locale(), request.countryCode(), request.city()));
  }

  public record IntakeRequest(
      @NotBlank @Size(max = 10_000) String text,
      @Size(max = 10) String locale,
      @JsonProperty("country_code") @Size(max = 2) String countryCode,
      @Size(max = 120) String city) {}
}
