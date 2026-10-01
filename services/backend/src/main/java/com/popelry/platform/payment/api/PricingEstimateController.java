package com.popelry.platform.payment.api;

import com.popelry.platform.common.web.ApiResponse;
import com.popelry.platform.payment.service.PriceEstimateService;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Consultation cost estimator — E1.
 *
 * <p>Public, because the expert profile is public: a visitor deciding whether to register must be
 * able to see what a consultation costs. The endpoint reads the same pricing resolution the booking
 * uses (see {@code PriceEstimateService}), so it is a quote and not an approximation — but it
 * remains <b>display-only</b>. The booking re-prices server-side, and a request body can never
 * carry an amount.
 */
@RestController
@RequestMapping("/v1/pricing")
public class PricingEstimateController {

  private final PriceEstimateService estimates;

  public PricingEstimateController(PriceEstimateService estimates) {
    this.estimates = estimates;
  }

  /**
   * @param minutes the consultation length; defaults to 30 and is bounded to 1–480
   * @param pricingModel optional {@code PER_MINUTE} / {@code FIXED}; resolved from the expert when
   *     omitted
   * @param consultationType optional; selects the default model for an expert offering {@code BOTH}
   */
  @GetMapping("/estimate")
  public ApiResponse<PriceEstimateService.Estimate> estimate(
      @RequestParam("expert_id") UUID expertId,
      @RequestParam(value = "minutes", required = false) Integer minutes,
      @RequestParam(value = "pricing_model", required = false) String pricingModel,
      @RequestParam(value = "consultation_type", required = false) String consultationType) {
    return ApiResponse.ok(estimates.estimate(expertId, pricingModel, minutes, consultationType));
  }
}
