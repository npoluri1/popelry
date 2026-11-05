package com.popelry.platform.referral.api;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.popelry.platform.auth.AuthenticatedPrincipal;
import com.popelry.platform.common.web.ApiResponse;
import com.popelry.platform.referral.ReferralService;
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
 * Referral endpoints — item F6.
 *
 * <p>Two of them, both acting on the caller's own identity: the summary is the caller's code and
 * their own tally, and the claim attributes the caller as the referee. There is deliberately no
 * "attribute someone else" or "read another account's referrals" route — the subject always comes
 * from the verified JWT, which is what makes self-referral something the server can refuse rather
 * than something a client could argue about.
 */
@RestController
@RequestMapping("/v1/referral")
public class ReferralController {

  private final ReferralService referrals;

  public ReferralController(ReferralService referrals) {
    this.referrals = referrals;
  }

  @GetMapping
  public ApiResponse<ReferralService.SummaryView> summary(@AuthenticationPrincipal Jwt jwt) {
    AuthenticatedPrincipal principal = AuthenticatedPrincipal.from(jwt);
    return ApiResponse.ok(referrals.summary(principal.userId(), principal.countryCode()));
  }

  @PostMapping("/claim")
  public ApiResponse<ReferralService.ClaimView> claim(
      @AuthenticationPrincipal Jwt jwt, @Valid @RequestBody ClaimRequest request) {
    AuthenticatedPrincipal principal = AuthenticatedPrincipal.from(jwt);
    return ApiResponse.ok(
        referrals.claim(principal.userId(), principal.countryCode(), request.code()));
  }

  /** {@code code} is validated in the service so the message reaches the caller in one place. */
  public record ClaimRequest(@JsonProperty("code") @NotBlank String code) {}
}
