package com.popelry.platform.payment.service;

import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import com.popelry.platform.expert.repository.ExpertRepository;
import java.util.Locale;
import java.util.Map;

/**
 * Resolves an expert's own price and pricing model.
 *
 * <p>Extracted from {@code BookingService} so that the estimator (E1) and the booking that follows
 * it read the same rule. Two copies of "which rate applies to this model" is how a quote and its
 * charge drift apart, and a quote that does not equal the charge is worse than no quote.
 *
 * <p>The source of a price today is the expert's own profile (the snapshot says {@code
 * expert_pricing}); the Stage 5 {@code PricingEngine} resolves configuration rules on top. Both
 * routes go through here for the expert-rate half, so a single change moves both.
 *
 * <p>No price is an error, never a fallback to zero: a consultation quoted at zero is a revenue
 * leak that surfaces in reconciliation.
 */
public final class ExpertPriceResolver {

  private ExpertPriceResolver() {}

  /**
   * Which model applies, refusing a model the expert does not offer, and choosing a default for
   * {@code BOTH}.
   */
  public static String resolveModel(
      ExpertRepository.ExpertRow expert, String requested, String consultationType) {
    String offered = expert.pricingModel() == null ? "PER_MINUTE" : expert.pricingModel();
    if (requested != null && !requested.isBlank()) {
      String value = requested.trim().toUpperCase(Locale.ROOT);
      if (!offered.equals("BOTH") && !offered.equals(value)) {
        throw new BusinessRuleException(
            ErrorCode.PRICING_NOT_CONFIGURED,
            "This expert does not offer that pricing model",
            Map.of("offered", offered, "requested", value));
      }
      return "BOTH".equals(offered) ? value : offered;
    }
    if ("BOTH".equals(offered)) {
      return switch (consultationType) {
        case "SCHEDULED", "PROJECT" -> "FIXED";
        default -> "PER_MINUTE";
      };
    }
    return offered;
  }

  /** The unit price for a resolved model: per-minute rate, or the fixed price. */
  public static long unitPrice(ExpertRepository.ExpertRow expert, String pricingModel) {
    Long price =
        "FIXED".equals(pricingModel) ? expert.fixedPriceMinor() : expert.pricePerMinuteMinor();
    if (price == null || price <= 0) {
      throw new BusinessRuleException(
          ErrorCode.PRICING_NOT_CONFIGURED,
          "This expert has not configured a price for that model",
          Map.of("pricing_model", pricingModel));
    }
    return price;
  }
}
