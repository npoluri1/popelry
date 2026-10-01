package com.popelry.platform.payment.service;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import com.popelry.platform.expert.repository.ExpertRepository;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;

/**
 * The consultation cost estimator behind {@code GET /v1/pricing/estimate} (E1).
 *
 * <p>It exists because the price previously appeared only after a booking was created, and the
 * moment a price appears late is the moment a customer leaves. The estimate is a <b>read</b> of the
 * same resolution the booking uses — it calls {@link ExpertPriceResolver}, the same class {@code
 * BookingService} calls — so the quote and the charge cannot drift.
 *
 * <p>Two rules make it safe to be public:
 *
 * <ul>
 *   <li><b>Display-only.</b> A client-supplied amount is not an input. The booking re-prices
 *       server-side, so a tampered estimate cannot change the charge.
 *   <li><b>No match is an error, never zero.</b> {@code PRICING_NOT_CONFIGURED}, the same failure
 *       the booking raises.
 * </ul>
 */
@Service
public class PriceEstimateService {

  /** A scheduled default when the client asks for no duration. Long enough to be useful. */
  private static final int DEFAULT_MINUTES = 30;

  /** Eight hours, matching the metering ceiling in {@code BookingService.MAX_BILLABLE}. */
  private static final int MAX_MINUTES = 480;

  private final ExpertRepository experts;

  public PriceEstimateService(ExpertRepository experts) {
    this.experts = experts;
  }

  public Estimate estimate(
      UUID expertId, String pricingModel, Integer minutes, String consultationType) {
    if (expertId == null) {
      throw new BusinessRuleException(ErrorCode.VALIDATION_ERROR, "expert_id is required");
    }

    // Only a bookable expert is priced. An unpublished draft's rate is not public
    // information, and the same filter the directory uses keeps the estimator honest.
    ExpertRepository.ExpertRow expert =
        experts
            .findById(expertId)
            .filter(ExpertRepository.ExpertRow::published)
            .filter(row -> "ACTIVE".equals(row.status()))
            .filter(row -> "VERIFIED".equals(row.verificationStatus()))
            .orElseThrow(
                () ->
                    new BusinessRuleException(
                        ErrorCode.NOT_FOUND,
                        "No such expert",
                        Map.of("expert_id", expertId.toString())));

    String type =
        consultationType == null || consultationType.isBlank()
            ? "CHAT"
            : consultationType.trim().toUpperCase(Locale.ROOT);

    String resolvedModel = ExpertPriceResolver.resolveModel(expert, pricingModel, type);
    long unitPriceMinor = ExpertPriceResolver.unitPrice(expert, resolvedModel);

    int quantity = minutes == null ? DEFAULT_MINUTES : minutes;
    if (quantity <= 0 || quantity > MAX_MINUTES) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "minutes must be between 1 and " + MAX_MINUTES,
          Map.of("minutes", quantity));
    }

    // FIXED ignores the duration; PER_MINUTE multiplies the rate. `Math.multiplyExact`
    // would throw on overflow, but the bound above caps the product far below Long.MAX.
    long grossMinor = "FIXED".equals(resolvedModel) ? unitPriceMinor : unitPriceMinor * quantity;

    return new Estimate(
        expert.id().toString(),
        resolvedModel,
        unitPriceMinor,
        "FIXED".equals(resolvedModel) ? 1 : quantity,
        grossMinor,
        // Displayed as today's configuration: tax is 0 pending counsel (see STAGE_5_STATUS.md).
        0L,
        grossMinor,
        expert.currency(),
        "expert_pricing",
        "expert_default");
  }

  /**
   * The estimate the client renders.
   *
   * <p>{@code total_minor} is what the customer would be charged for the given duration. {@code
   * resolved_from} names the scope the rate came from, so the UI can say "this expert's rate"
   * rather than implying a platform price.
   */
  public record Estimate(
      @JsonProperty("expert_id") String expertId,
      @JsonProperty("pricing_model") String pricingModel,
      @JsonProperty("unit_price_minor") long unitPriceMinor,
      @JsonProperty("quantity") int quantity,
      @JsonProperty("gross_minor") long grossMinor,
      @JsonProperty("tax_minor") long taxMinor,
      @JsonProperty("total_minor") long totalMinor,
      @JsonProperty("currency") String currency,
      @JsonProperty("source") String source,
      @JsonProperty("resolved_from") String resolvedFrom) {}
}
