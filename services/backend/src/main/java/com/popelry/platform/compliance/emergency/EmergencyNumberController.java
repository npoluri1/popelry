package com.popelry.platform.compliance.emergency;

import com.popelry.platform.auth.AuthenticatedPrincipal;
import com.popelry.platform.common.web.ApiResponse;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Staff surface for per-country emergency-number verification (Stage 9, item E5).
 *
 * <p>Reading is separated from writing for the same reason as the retention surface: the report is
 * something every compliance role should be able to see on a dashboard, while a reconcile stamps
 * {@code emergency_verified} — a claim about a number that can hurt someone if it is wrong — so it
 * is restricted to the roles that can already approve an erasure by hand.
 *
 * <p>There is deliberately no endpoint that marks a country verified without comparing it to the
 * reference. Verification is the output of the comparison, never an input to it.
 */
@RestController
@RequestMapping("/v1/admin/emergency")
@PreAuthorize(
    "hasAnyAuthority('ROLE_COMPLIANCE','ROLE_ADMIN','ROLE_SUPER_ADMIN','ROLE_COUNTRY_ADMIN')")
public class EmergencyNumberController {

  private final EmergencyNumberService emergency;

  public EmergencyNumberController(EmergencyNumberService emergency) {
    this.emergency = emergency;
  }

  /** Every country, its stored numbers, the reference's numbers, and the verification state. */
  @GetMapping("/status")
  public ApiResponse<EmergencyNumberService.Report> status() {
    return ApiResponse.ok(emergency.status());
  }

  /**
   * Re-checks every country against the reference and re-stamps the verification columns.
   *
   * <p>Matching rows become verified with their source; mismatches and unknown countries become
   * unverified. The run is audited with its outcome.
   */
  @PostMapping("/reconcile")
  public ApiResponse<EmergencyNumberService.Report> reconcile(@AuthenticationPrincipal Jwt jwt) {
    AuthenticatedPrincipal principal = AuthenticatedPrincipal.from(jwt);
    return ApiResponse.ok(emergency.reconcile(principal.userId(), actorRole(principal)));
  }

  /** The role written to {@code audit_logs.actor_role}; several roles are recorded whole. */
  private static String actorRole(AuthenticatedPrincipal principal) {
    return principal.roles().isEmpty() ? "UNKNOWN" : String.join(",", principal.roles());
  }
}
