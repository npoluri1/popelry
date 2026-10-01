package com.popelry.platform.refund;

import static org.assertj.core.api.Assertions.assertThat;

import com.popelry.platform.refund.service.RefundPolicy;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** Stage 8, item D3 — refund eligibility and expert-share arithmetic, without a database. */
class RefundPolicyTest {

  @Test
  @DisplayName("a request is capped at what remains after earlier refunds")
  void clampedToRemaining() {
    RefundPolicy.Decision decision = RefundPolicy.evaluate(10_000, 4_000, 100_000);
    assertThat(decision.isEligible()).isTrue();
    assertThat(decision.refundableMinor()).isEqualTo(6_000);
    assertThat(decision.remainingMinor()).isEqualTo(6_000);
  }

  @Test
  @DisplayName("an omitted amount becomes the full remaining amount")
  void omittedAmountIsFullRemaining() {
    RefundPolicy.Decision decision = RefundPolicy.evaluate(5_000, 0, 0);
    assertThat(decision.refundableMinor()).isEqualTo(5_000);
  }

  @Test
  @DisplayName("a partially requested amount is honoured as-is")
  void partialRequestHonoured() {
    RefundPolicy.Decision decision = RefundPolicy.evaluate(5_000, 0, 1_200);
    assertThat(decision.refundableMinor()).isEqualTo(1_200);
  }

  @Test
  @DisplayName("a fully refunded payment is not eligible for more")
  void fullyRefundedIsNotEligible() {
    RefundPolicy.Decision decision = RefundPolicy.evaluate(5_000, 5_000, 500);
    assertThat(decision.isEligible()).isFalse();
    assertThat(decision.refundableMinor()).isZero();
  }

  @Test
  @DisplayName("the expert's reversal is proportional, rounded down to the expert's benefit")
  void expertReversalIsProportional() {
    assertThat(RefundPolicy.expertReversal(8_000, 10_000, 5_000)).isEqualTo(4_000);
    // Integer division floors: the platform absorbs the rounding, never the expert.
    assertThat(RefundPolicy.expertReversal(3_333, 10_000, 3_333)).isEqualTo(1_110);
    assertThat(RefundPolicy.expertReversal(0, 10_000, 5_000)).isZero();
  }
}
