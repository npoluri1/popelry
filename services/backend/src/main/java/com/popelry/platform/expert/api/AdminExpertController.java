package com.popelry.platform.expert.api;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.popelry.platform.auth.AuthenticatedPrincipal;
import com.popelry.platform.common.web.ApiResponse;
import com.popelry.platform.expert.repository.ExpertRepository;
import com.popelry.platform.expert.service.ExpertVerificationService;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Reviewing expert verification.
 *
 * <p>Scoped twice, like the user admin endpoint, and for the same reason:
 *
 * <ol>
 *   <li>{@code expert:verify} answers "may this caller review verification at all".
 *   <li>the country check answers "may this caller review <em>this</em> case".
 * </ol>
 *
 * <p>A country administrator reviewing an identity document belonging to an expert in another
 * market is a data-protection problem, not just an organisational one — the document is a passport.
 * The scope check therefore returns {@code RESOURCE_NOT_IN_SCOPE} (403) and is applied to the queue
 * as a filter as well as to the decision, so the rows are never even sent.
 */
@RestController
@RequestMapping("/v1/admin/experts")
@PreAuthorize("hasAuthority('expert:verify')")
public class AdminExpertController {

  private final ExpertVerificationService verifications;
  private final ExpertRepository experts;

  public AdminExpertController(ExpertVerificationService verifications, ExpertRepository experts) {
    this.verifications = verifications;
    this.experts = experts;
  }

  /**
   * The pending cases, scoped to the caller's country unless they are global.
   *
   * <p>Filtered in Java rather than in the query because the queue is bounded by {@code limit} and
   * ordered oldest-first: filtering in SQL would return fewer than {@code limit} rows for a
   * country-scoped reviewer while more cases exist further down, and the reviewer would see an
   * empty queue with work in it.
   */
  @GetMapping("/pending-verification")
  public ApiResponse<List<ExpertVerificationService.QueueItem>> pending(
      @AuthenticationPrincipal Jwt jwt,
      @RequestParam(required = false, name = "include_claimed", defaultValue = "false")
          boolean includeClaimed,
      @RequestParam(required = false, defaultValue = "50") int limit) {
    AuthenticatedPrincipal caller = AuthenticatedPrincipal.from(jwt);
    boolean global =
        caller.roles().contains("SUPER_ADMIN") || caller.roles().contains("COMPLIANCE");

    List<ExpertVerificationService.QueueItem> queue = verifications.queue(includeClaimed, limit);
    if (global) {
      return ApiResponse.ok(queue);
    }
    return ApiResponse.ok(
        queue.stream()
            .filter(
                item ->
                    caller.countryCode() != null && caller.countryCode().equals(item.countryCode()))
            .toList());
  }

  /** Takes a case so two reviewers do not decide the same identity document twice. */
  @PostMapping("/verifications/{verificationId}/claim")
  public ApiResponse<ExpertVerificationService.QueueItem> claim(
      @AuthenticationPrincipal Jwt jwt, @PathVariable UUID verificationId) {
    AuthenticatedPrincipal caller = AuthenticatedPrincipal.from(jwt);
    requireInScope(caller, verificationId);
    return ApiResponse.ok(verifications.claim(verificationId, caller.userId()));
  }

  /**
   * Approves or rejects.
   *
   * <p>The expert id is in the path in API_SPEC ({@code /v1/admin/experts/{id}/verify}); it is
   * carried here as well and checked against the case, so a mismatched pair is a 400 rather than a
   * decision recorded against the wrong expert.
   */
  @PostMapping("/{expertId}/verifications/{verificationId}/decision")
  public ApiResponse<ExpertVerificationService.Decision> decide(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable UUID expertId,
      @PathVariable UUID verificationId,
      @RequestBody DecisionRequest request) {
    AuthenticatedPrincipal caller = AuthenticatedPrincipal.from(jwt);
    ExpertRepository.VerificationRow row = requireInScope(caller, verificationId);
    if (!row.expertId().equals(expertId)) {
      throw new com.popelry.platform.common.error.BusinessRuleException(
          com.popelry.platform.common.error.ErrorCode.VALIDATION_ERROR,
          "That verification case belongs to a different expert");
    }
    return ApiResponse.ok(
        verifications.decide(
            verificationId,
            caller.userId(),
            Boolean.TRUE.equals(request.approve()),
            request.notes(),
            request.expiresAt()));
  }

  /**
   * Loads a case and enforces country scope.
   *
   * <p>A missing case is 404; a case in another country is 403. The distinction is deliberate — the
   * reviewer is entitled to know the case exists and that it is out of their scope, and a 404 there
   * would send them to support to report a bug.
   */
  private ExpertRepository.VerificationRow requireInScope(
      AuthenticatedPrincipal caller, UUID verificationId) {
    ExpertRepository.VerificationRow row =
        experts
            .verification(verificationId)
            .orElseThrow(
                () ->
                    new com.popelry.platform.common.error.BusinessRuleException(
                        com.popelry.platform.common.error.ErrorCode.NOT_FOUND,
                        "No such verification case",
                        java.util.Map.of("verification_id", verificationId)));

    boolean global =
        caller.roles().contains("SUPER_ADMIN") || caller.roles().contains("COMPLIANCE");
    if (global) {
      return row;
    }
    String caseCountry =
        experts.findById(row.expertId()).map(ExpertRepository.ExpertRow::countryCode).orElse(null);
    if (caller.countryCode() == null || !caller.countryCode().equals(caseCountry)) {
      throw new com.popelry.platform.common.error.BusinessRuleException(
          com.popelry.platform.common.error.ErrorCode.RESOURCE_NOT_IN_SCOPE,
          "That case is outside your country scope",
          java.util.Map.of("country_code", String.valueOf(caseCountry)));
    }
    return row;
  }

  public record DecisionRequest(
      Boolean approve, String notes, @JsonProperty("expires_at") Instant expiresAt) {}
}
