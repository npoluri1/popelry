package com.popelry.platform.refund.service;

/**
 * Refund eligibility — Stage 8, item D3.
 *
 * <p>Policy is a pure function so it is assertable without a database, the same reason
 * {@code ConsultationMeter} is pure. It answers one question: given what was paid and what has
 * already been refunded, how much of the requested amount can this booking actually support?
 *
 * <p>It never computes from a client-supplied total. The paid amount and the already-refunded total
 * come from the money tables, and the request may only lower the result, never raise it.
 */
public final class RefundPolicy {

  private RefundPolicy() {}

  public enum Eligibility {
    ELIGIBLE,
    NOT_ELIGIBLE
  }

  /**
   * @param paidMinor the payment's full captured amount
   * @param alreadyRefundedMinor the sum of refunds already posted against it
   * @param requestedMinor what the customer asked for; clamped to what remains
   */
  public static Decision evaluate(
      long paidMinor, long alreadyRefundedMinor, long requestedMinor) {
    long remaining = paidMinor - alreadyRefundedMinor;
    if (remaining <= 0) {
      return new Decision(Eligibility.NOT_ELIGIBLE, 0, remaining);
    }
    long amount = requestedMinor <= 0 ? remaining : Math.min(requestedMinor, remaining);
    return new Decision(Eligibility.ELIGIBLE, amount, remaining);
  }

  /**
   * The expert's share of a refund — proportional to their earning on the payment, rounded down so
   * the platform absorbs the rounding rather than the expert.
   */
  public static long expertReversal(long expertEarningMinor, long paidMinor, long refundMinor) {
    if (paidMinor <= 0 || refundMinor <= 0 || expertEarningMinor <= 0) {
      return 0L;
    }
    return expertEarningMinor * refundMinor / paidMinor;
  }

  public record Decision(Eligibility eligibility, long refundableMinor, long remainingMinor) {

    public boolean isEligible() {
      return eligibility == Eligibility.ELIGIBLE;
    }
  }
}
