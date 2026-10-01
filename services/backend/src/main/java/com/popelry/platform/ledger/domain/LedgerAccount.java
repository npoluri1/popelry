package com.popelry.platform.ledger.domain;

/**
 * Ledger accounts. Every financial movement in the platform posts to these.
 *
 * <p>Deliberately a closed set. Adding an account means understanding its double-entry partner,
 * which is the point — an unbounded account list is how ledgers drift out of balance.
 */
public enum LedgerAccount {

  /**
   * What customers owe us. A liability, so credit-normal: a captured charge debits the balance (the
   * debt is discharged as cash arrives) and a refund credits it back.
   */
  CUSTOMER_PAYABLE(false),

  /** What we owe experts. Credited when a charge is captured; debited on payout. */
  EXPERT_PAYABLE(false),

  /** Platform commission. Credited on capture; the source of platform revenue reporting. */
  PLATFORM_REVENUE(false),

  /**
   * The payment provider's clearing account. Debited on payout, credited on provider settlement.
   */
  PAYMENT_GATEWAY(true),

  /** Tax collected on behalf of the authority. */
  TAX_PAYABLE(false),

  /** Cost of promotional credits. */
  PROMOTION_EXPENSE(false),

  /**
   * Clearing account for refund reconciliation. Not posted by the charge or refund mirror — those
   * are self-balancing. Reserved for the provider-side settlement entry, where money actually
   * leaves the gateway account and needs isolating from revenue.
   */
  REFUND_CLEARING(true);

  private final boolean debitNormal;

  LedgerAccount(boolean debitNormal) {
    this.debitNormal = debitNormal;
  }

  /**
   * Whether this account normally increases on a debit. Liabilities and assets are debit-normal;
   * revenue and payables are credit-normal. Displaying a balance without respecting the normal
   * balance is how dashboards end up showing revenue as negative.
   */
  public boolean isDebitNormal() {
    return debitNormal;
  }
}
