package com.popelry.platform.payment;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.expert.repository.ExpertRepository;
import com.popelry.platform.payment.service.ExpertPriceResolver;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * The pricing rule shared by the booking and the estimator (E1).
 *
 * <p>Worth testing without a database because its failure mode is a <em>quote that does not equal
 * the charge</em>. The estimator calls the same resolver the booking calls, so these assertions are
 * what keep the two from drifting; a divergence would be a customer shown one number and billed
 * another.
 */
class ExpertPriceResolverTest {

  private static ExpertRepository.ExpertRow expert(
      String pricingModel, Long perMinuteMinor, Long fixedMinor) {
    return new ExpertRepository.ExpertRow(
        UUID.randomUUID(),
        UUID.randomUUID(),
        "IN",
        null,
        5,
        "VERIFIED",
        pricingModel,
        perMinuteMinor,
        fixedMinor,
        "INR",
        0.9,
        10,
        0.4,
        0.05,
        4.8,
        20,
        false,
        null,
        null,
        java.time.Instant.now(),
        "ACTIVE");
  }

  @Test
  @DisplayName("PER_MINUTE uses the per-minute rate and ignores the fixed price")
  void perMinuteRate() {
    ExpertRepository.ExpertRow row = expert("PER_MINUTE", 2500L, 999_999L);
    assertThat(ExpertPriceResolver.resolveModel(row, null, "CHAT")).isEqualTo("PER_MINUTE");
    assertThat(ExpertPriceResolver.unitPrice(row, "PER_MINUTE")).isEqualTo(2500L);
  }

  @Test
  @DisplayName("FIXED uses the fixed price")
  void fixedPrice() {
    ExpertRepository.ExpertRow row = expert("FIXED", 2500L, 150_000L);
    assertThat(ExpertPriceResolver.unitPrice(row, "FIXED")).isEqualTo(150_000L);
  }

  @Test
  @DisplayName("a model the expert does not offer is refused, never substituted")
  void unofferedModelIsRefused() {
    ExpertRepository.ExpertRow row = expert("PER_MINUTE", 2500L, null);
    assertThatThrownBy(() -> ExpertPriceResolver.resolveModel(row, "FIXED", "CHAT"))
        .isInstanceOf(BusinessRuleException.class)
        .hasMessageContaining("does not offer");
  }

  @Test
  @DisplayName("BOTH resolves by consultation type: scheduled is fixed, live is per-minute")
  void bothResolvesByType() {
    ExpertRepository.ExpertRow row = expert("BOTH", 2500L, 150_000L);
    assertThat(ExpertPriceResolver.resolveModel(row, null, "SCHEDULED")).isEqualTo("FIXED");
    assertThat(ExpertPriceResolver.resolveModel(row, null, "PROJECT")).isEqualTo("FIXED");
    assertThat(ExpertPriceResolver.resolveModel(row, null, "CHAT")).isEqualTo("PER_MINUTE");
    assertThat(ExpertPriceResolver.resolveModel(row, null, "VIDEO")).isEqualTo("PER_MINUTE");
  }

  @Test
  @DisplayName("a null pricing model defaults to PER_MINUTE, not to an error")
  void nullModelDefaults() {
    ExpertRepository.ExpertRow row = expert(null, 2500L, null);
    assertThat(ExpertPriceResolver.resolveModel(row, null, "CHAT")).isEqualTo("PER_MINUTE");
  }

  @Test
  @DisplayName("a missing or zero price is PRICING_NOT_CONFIGURED, never free")
  void missingPriceIsAnError() {
    ExpertRepository.ExpertRow noRate = expert("PER_MINUTE", null, null);
    assertThatThrownBy(() -> ExpertPriceResolver.unitPrice(noRate, "PER_MINUTE"))
        .isInstanceOf(BusinessRuleException.class)
        .hasMessageContaining("has not configured a price");

    ExpertRepository.ExpertRow zero = expert("PER_MINUTE", 0L, null);
    assertThatThrownBy(() -> ExpertPriceResolver.unitPrice(zero, "PER_MINUTE"))
        .isInstanceOf(BusinessRuleException.class);
  }
}
