package com.popelry.platform.expert.onboarding.api;

import com.fasterxml.jackson.databind.JsonNode;
import com.popelry.platform.auth.AuthenticatedPrincipal;
import com.popelry.platform.common.web.ApiResponse;
import com.popelry.platform.expert.onboarding.ExpertOnboardingService;
import com.popelry.platform.expert.onboarding.ExpertOnboardingService.Step;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import java.util.Locale;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * The expert signup funnel — Stage 10, Wave F (F5).
 *
 * <p>Every route acts on the caller's own application. There is no user id in the path, the query
 * or the body, and there must not be one: the earlier draft read
 * {@code @RequestAttribute("user_id")}, which no filter in this application sets, so every call
 * failed — and the clients were sending an {@code x-user-id} header that nothing checked, meaning
 * an unauthenticated caller could have completed and submitted somebody else's application.
 *
 * <p>Step names come from {@link Step}, so an unknown step is a 400 from Jackson's enum binding
 * rather than a row written with a step no other code knows how to interpret.
 */
@RestController
@RequestMapping("/v1/onboarding/expert")
public class OnboardingController {

  private final ExpertOnboardingService onboarding;

  public OnboardingController(ExpertOnboardingService onboarding) {
    this.onboarding = onboarding;
  }

  /** Where the applicant is. Returns an empty funnel rather than 404 for a new applicant. */
  @GetMapping
  public ApiResponse<ExpertOnboardingService.Progress> progress(@AuthenticationPrincipal Jwt jwt) {
    return ApiResponse.ok(onboarding.progress(AuthenticatedPrincipal.from(jwt).userId()));
  }

  /**
   * Saves one step.
   *
   * <p>Validated before the write, and merged into what is already stored rather than replacing it:
   * the client sends a step at a time, so a wholesale write would erase the steps already done.
   */
  @PostMapping("/step")
  public ApiResponse<ExpertOnboardingService.Progress> saveStep(
      @AuthenticationPrincipal Jwt jwt, @Valid @RequestBody SaveStepRequest request) {
    return ApiResponse.ok(
        onboarding.saveStep(
            AuthenticatedPrincipal.from(jwt).userId(), request.step(), request.data()));
  }

  /**
   * Submits the application for review.
   *
   * <p>Writes the {@code experts} row with {@code verification_status = 'PENDING'} and leaves
   * {@code profile_published_at} null, so the applicant stays out of search until a reviewer
   * approves them. Idempotent: a repeated submit returns the original result.
   */
  @PostMapping("/submit")
  public ApiResponse<ExpertOnboardingService.Progress> submit(@AuthenticationPrincipal Jwt jwt) {
    AuthenticatedPrincipal principal = AuthenticatedPrincipal.from(jwt);
    return ApiResponse.ok(onboarding.submit(principal.userId(), actorRole(principal)));
  }

  private static String actorRole(AuthenticatedPrincipal principal) {
    return principal.roles().isEmpty()
        ? "UNKNOWN"
        : principal.roles().stream()
            .map(r -> r.toUpperCase(Locale.ROOT))
            .reduce((a, b) -> a + "," + b)
            .orElse("UNKNOWN");
  }

  /**
   * @param data the step's payload. Deliberately a free-form {@code JsonNode} validated in the
   *     service: the four steps carry genuinely different shapes, and the rules that matter — that
   *     a {@code BOTH} price has both numbers, that a slot ends after it starts — are cross-field
   *     and cannot be expressed as annotations.
   */
  public record SaveStepRequest(@NotNull Step step, @NotNull JsonNode data) {}
}
