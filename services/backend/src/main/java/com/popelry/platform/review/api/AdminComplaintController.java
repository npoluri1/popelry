package com.popelry.platform.review.api;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.popelry.platform.auth.AuthenticatedPrincipal;
import com.popelry.platform.common.web.ApiResponse;
import com.popelry.platform.review.service.ComplaintAdminService;
import com.popelry.platform.review.service.ComplaintAdminService.ComplaintRow;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.Map;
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
 * The complaints queue for support — Stage 8, item D7.
 *
 * <p>Staff-only by method security, matching the other operational surfaces: a complaint names its
 * reporter and often another person, so the queue is not customer-visible. The customer's own view
 * stays at {@code GET /v1/complaints} in {@link ReviewController}.
 */
@RestController
@RequestMapping("/v1/admin/complaints")
@PreAuthorize(
    "hasAnyAuthority('ROLE_SUPPORT','ROLE_COMPLIANCE','ROLE_ADMIN','ROLE_SUPER_ADMIN','ROLE_COUNTRY_ADMIN')")
public class AdminComplaintController {

  private final ComplaintAdminService complaints;

  public AdminComplaintController(ComplaintAdminService complaints) {
    this.complaints = complaints;
  }

  /** The queue, newest first, optionally filtered by {@code state} and {@code severity}. */
  @GetMapping
  public ApiResponse<List<ComplaintRow>> queue(
      @RequestParam(name = "state", required = false) String state,
      @RequestParam(name = "severity", required = false) String severity,
      @RequestParam(name = "limit", required = false, defaultValue = "100") int limit) {
    return ApiResponse.ok(complaints.queue(state, severity, limit));
  }

  /** Open work by severity, for the queue header. */
  @GetMapping("/summary")
  public ApiResponse<Map<String, Integer>> summary() {
    return ApiResponse.ok(complaints.openBySeverity());
  }

  /** Records a resolution or an investigation start. */
  @PostMapping("/{id}/resolve")
  public ApiResponse<ComplaintRow> resolve(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable UUID id,
      @Valid @RequestBody ResolveRequest request) {
    AuthenticatedPrincipal caller = AuthenticatedPrincipal.from(jwt);
    String actorRole = caller.roles().isEmpty() ? "SUPPORT" : caller.roles().get(0);
    return ApiResponse.ok(
        complaints.resolve(caller.userId(), actorRole, id, request.status(), request.resolution()));
  }

  public record ResolveRequest(
      @NotBlank String status, @JsonProperty("resolution") @Size(max = 4000) String resolution) {}
}
