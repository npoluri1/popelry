package com.popelry.platform.ledger.domain;

/** What a ledger group represents. Determines reporting treatment, not arithmetic. */
public enum LedgerEntryType {
  CONSULTATION,
  PROJECT,
  SUBSCRIPTION,
  SERVICE,
  REFUND,
  ADJUSTMENT,
  PAYOUT,
  TAX,
  PROMOTION_CREDIT
}
