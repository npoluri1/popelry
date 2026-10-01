package com.popelry.platform.payment.service;

import java.util.UUID;

/** A pricing rule. Backed by {@code pricing_rules}; never hard-coded in Java. */
public record PricingRule(
    UUID ruleId,
    String countryCode,
    String currency,
    String categoryKey,
    String subcategoryKey,
    UUID expertId,
    Long pricePerMinuteMinor,
    Long fixedPriceMinor,
    int taxRateBps,
    int platformFeeBps,
    boolean active) {

  /**
   * The per-minute price, guaranteed non-null.
   *
   * <p>The component is a boxed {@code Long} because the column is nullable: a row can carry a
   * per-minute price, a fixed price, or both, and which one is required depends on the billing
   * mode. The accessor cannot simply narrow the return type — a record accessor must match its
   * component's type exactly, and the compiler rejects {@code long} for a {@code Long} component.
   *
   * <p>So the checked accessor is a separate method with an explicit name. {@code require...} in
   * the signature means a caller can see at the call site that a missing price is a failure, not a
   * zero — a silent zero here would bill a consultation at nothing.
   */
  public long requirePricePerMinuteMinor() {
    if (pricePerMinuteMinor == null) {
      throw new IllegalStateException("Rule %s has no per-minute price".formatted(ruleId));
    }
    return pricePerMinuteMinor;
  }

  /** The fixed price, guaranteed non-null. See {@link #requirePricePerMinuteMinor()}. */
  public long requireFixedPriceMinor() {
    if (fixedPriceMinor == null) {
      throw new IllegalStateException("Rule %s has no fixed price".formatted(ruleId));
    }
    return fixedPriceMinor;
  }
}
