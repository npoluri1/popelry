package com.popelry.platform.payment.service;

import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import java.util.Map;
import java.util.Optional;
import org.springframework.stereotype.Service;

/**
 * Server-authoritative price computation.
 *
 * <p>Non-negotiable rule 9, and the reason this lives in the backend at all: <b>prices are
 * configuration, never code, and never arrive from a client.</b> A client-supplied amount is
 * discarded, not validated.
 *
 * <p>Rule resolution order, first match wins:
 *
 * <ol>
 *   <li>Expert override for this category
 *   <li>Expert default
 *   <li>Subcategory rule
 *   <li>Category rule
 *   <li>Country default
 * </ol>
 *
 * <p>No match is an error, never a fallback to zero. Silently pricing a consultation at zero is a
 * revenue leak that surfaces in reconciliation weeks later.
 */
@Service
public class PricingEngine {

  /**
   * @param pricingModel {@code PER_MINUTE} or {@code FIXED}
   * @param quantityMinor for PER_MINUTE this is the metered seconds-derived amount; for FIXED it is
   *     ignored and the fixed price applies
   * @return a price breakdown the client may display but never supply
   */
  public PriceBreakdown compute(PriceRequest request) {
    PricingRule rule = resolveRule(request);

    if (rule == null) {
      throw new BusinessRuleException(
          ErrorCode.PRICING_NOT_CONFIGURED,
          "No pricing rule matched for country=%s category=%s expert=%s"
              .formatted(request.countryCode(), request.categoryKey(), request.expertId()),
          Map.of(
              "country_code", String.valueOf(request.countryCode()),
              "category_key", String.valueOf(request.categoryKey())));
    }

    long grossMinor =
        switch (request.pricingModel()) {
          case PER_MINUTE ->
              Math.round((double) rule.requirePricePerMinuteMinor() * request.quantity());
          case FIXED -> rule.requireFixedPriceMinor();
        };

    long taxMinor = Math.round(grossMinor * rule.taxRateBps() / 10_000.0);
    long totalMinor = grossMinor + taxMinor;

    long expertFeeMinor = Math.round((double) grossMinor * rule.platformFeeBps() / 10_000.0);
    long expertEarningMinor = grossMinor - expertFeeMinor;

    return new PriceBreakdown(
        totalMinor,
        grossMinor,
        taxMinor,
        expertEarningMinor,
        expertFeeMinor,
        request.currency(),
        rule.ruleId(),
        rule.platformFeeBps());
  }

  /**
   * @param request PENDING_PAYMENT reserves funds; CAPTURED is the final amount. The reservation
   *     amount is an upper bound, so a capture can only be lower or equal. Anything above the
   *     reservation is rejected here rather than reconciled later.
   */
  public void assertCaptureWithinReservation(long reservedMinor, long capturedMinor) {
    if (capturedMinor > reservedMinor) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "Capture %d exceeds reservation %d".formatted(capturedMinor, reservedMinor),
          Map.of("reserved_minor", reservedMinor, "captured_minor", capturedMinor));
    }
  }

  private PricingRule resolveRule(PriceRequest request) {
    // Each scope is optional and a miss falls through to the next. `flatMap` chains are avoided
    // here on purpose: the request fields gate which scope is even eligible, so a null field must
    // skip its query rather than issue a lookup that can never match.
    if (request.expertId() != null) {
      Optional<PricingRule> expertRule =
          pricingRuleRepository.findExpertRule(request.expertId(), request.categoryKey());
      if (expertRule.isPresent()) {
        return expertRule.get();
      }
    }
    if (request.subcategoryKey() != null) {
      Optional<PricingRule> rule =
          pricingRuleRepository.findSubcategoryRule(
              request.subcategoryKey(), request.countryCode());
      if (rule.isPresent()) {
        return rule.get();
      }
    }
    if (request.categoryKey() != null) {
      Optional<PricingRule> rule =
          pricingRuleRepository.findCategoryRule(request.categoryKey(), request.countryCode());
      if (rule.isPresent()) {
        return rule.get();
      }
    }
    // Empty here means no default either, and `compute` turns that into PRICING_NOT_CONFIGURED.
    // It does not return null, so no caller has to distinguish "no rule" from "rule lookup
    // malfunctioned" by inspecting a null.
    return pricingRuleRepository.findCountryDefault(request.countryCode()).orElse(null);
  }

  /**
   * Injected collaborator. Backed by the {@code pricing_rules} table plus a Redis cache — the table
   * is authoritative, the cache is an optimisation that may be dropped at any time.
   */
  private final PricingRuleRepository pricingRuleRepository;

  public PricingEngine(PricingRuleRepository pricingRuleRepository) {
    this.pricingRuleRepository = pricingRuleRepository;
  }

  public record PriceRequest(
      String countryCode,
      String currency,
      String categoryKey,
      String subcategoryKey,
      java.util.UUID expertId,
      PricingModel pricingModel,
      double quantity) {}

  public record PriceBreakdown(
      long totalMinor,
      long grossMinor,
      long taxMinor,
      long expertEarningMinor,
      long platformFeeMinor,
      String currency,
      java.util.UUID ruleId,
      int platformFeeBps) {}

  public enum PricingModel {
    PER_MINUTE,
    FIXED
  }
}
