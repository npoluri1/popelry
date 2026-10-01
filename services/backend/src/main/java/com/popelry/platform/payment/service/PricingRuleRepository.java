package com.popelry.platform.payment.service;

import java.util.Optional;
import java.util.UUID;

/**
 * Pricing rule lookup. Implementation is a Spring Data repository plus a Redis cache.
 *
 * <p>Every lookup returns {@link Optional} rather than {@code null}. "No rule for this scope" is
 * the normal case for most lookups, not an exceptional one — a request for a category nobody has
 * priced yet should flow through the resolution order to the next scope. A nullable return makes
 * each call site a null check, and a forgotten one is a {@link NullPointerException} at the point
 * of use rather than an empty {@link Optional} that reads as an intentional absence.
 */
public interface PricingRuleRepository {

  /** Expert-specific override for a category. Highest precedence. */
  Optional<PricingRule> findExpertRule(UUID expertId, String categoryKey);

  Optional<PricingRule> findSubcategoryRule(String subcategoryKey, String countryCode);

  Optional<PricingRule> findCategoryRule(String categoryKey, String countryCode);

  /** Last resort before failing with {@code PRICING_NOT_CONFIGURED}. */
  Optional<PricingRule> findCountryDefault(String countryCode);
}
