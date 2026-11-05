package com.popelry.platform.retention.api;

import com.popelry.platform.auth.AuthenticatedPrincipal;
import com.popelry.platform.common.web.ApiResponse;
import com.popelry.platform.retention.RetentionService;
import java.time.Instant;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Staff surface for retention — Stage 9.
 *
 * <p>Reading is separated from writing because the two have genuinely different blast radii. The
 * report is a count of personal data past its policy, which every compliance role needs. A sweep
 * deletes it, so it is restricted to the roles that can already approve an erasure by hand.
 */
@RestController
@RequestMapping("/v1/admin/retention")
@PreAuthorize("hasAnyAuthority('ROLE_COMPLIANCE','ROLE_ADMIN','ROLE_SUPER_ADMIN')")
public class RetentionController {

  private final RetentionService retention;

  public RetentionController(RetentionService retention) {
    this.retention = retention;
  }

  /** Per-dataset policy, period, cutoff and how many rows are currently due. Reads nothing away. */
  @GetMapping("/report")
  public ApiResponse<RetentionService.RetentionReport> report() {
    return ApiResponse.ok(retention.report(Instant.now()));
  }

  /**
   * Runs a sweep.
   *
   * <p>{@code force} is required to delete when the environment is in dry-run, and defaults to
   * false, so posting here with an empty body is a safe no-op rather than a deletion.
   */
  @PostMapping("/run")
  public ApiResponse<RetentionService.RetentionRun> run(
      @AuthenticationPrincipal Jwt jwt, @RequestBody(required = false) SweepRequest request) {
    AuthenticatedPrincipal principal = AuthenticatedPrincipal.from(jwt);
    boolean force = request != null && Boolean.TRUE.equals(request.force());
    return ApiResponse.ok(
        retention.run(Instant.now(), principal.userId(), actorRole(principal), force));
  }

  /**
   * The role written to {@code audit_logs.actor_role}.
   *
   * <p>There can be several, and the column is one string, so the list is recorded whole rather
   * than picking a winner: a run authorised by COMPLIANCE *and* ADMIN should be readable as exactly
   * that.
   */
  private static String actorRole(AuthenticatedPrincipal principal) {
    return principal.roles().isEmpty() ? "UNKNOWN" : String.join(",", principal.roles());
  }

  public record SweepRequest(Boolean force) {}
}
