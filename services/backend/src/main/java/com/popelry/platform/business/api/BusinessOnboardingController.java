package com.popelry.platform.business.api;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.popelry.platform.auth.AuthenticatedPrincipal;
import com.popelry.platform.business.service.BusinessOnboardingService;
import com.popelry.platform.common.web.ApiResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Business signup funnel (Stage 10, F5) — the organisational counterpart to the expert funnel.
 *
 * <p>Single-step: the form is short enough that resume machinery would be ceremony. The subject is
 * read from the token, never from the body.
 */
@RestController
@RequestMapping("/v1/onboarding/business")
public class BusinessOnboardingController {

  private final BusinessOnboardingService onboarding;

  public BusinessOnboardingController(BusinessOnboardingService onboarding) {
    this.onboarding = onboarding;
  }

  @GetMapping
  public ApiResponse<BusinessOnboardingService.ApplicationView> current(
      @AuthenticationPrincipal Jwt jwt) {
    AuthenticatedPrincipal principal = AuthenticatedPrincipal.from(jwt);
    return ApiResponse.ok(onboarding.current(principal.userId()));
  }

  @PostMapping
  public ApiResponse<BusinessOnboardingService.ApplicationView> save(
      @AuthenticationPrincipal Jwt jwt, @Valid @RequestBody BusinessApplicationRequest request) {
    AuthenticatedPrincipal principal = AuthenticatedPrincipal.from(jwt);
    return ApiResponse.ok(
        onboarding.save(
            principal.userId(),
            principal.countryCode(),
            new BusinessOnboardingService.ApplicationInput(
                request.companyName(),
                request.contactName(),
                request.email(),
                request.phone(),
                request.categoryKey(),
                request.teamSize(),
                request.message())));
  }

  public record BusinessApplicationRequest(
      @JsonProperty("company_name") @NotBlank String companyName,
      @JsonProperty("contact_name") @NotBlank String contactName,
      @JsonProperty("email") @NotBlank String email,
      @JsonProperty("phone") String phone,
      @JsonProperty("category_key") String categoryKey,
      @JsonProperty("team_size") String teamSize,
      @JsonProperty("message") String message) {}
}
