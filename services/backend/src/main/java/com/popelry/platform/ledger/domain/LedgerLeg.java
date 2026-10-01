package com.popelry.platform.ledger.domain;

/**
 * One posting: a single debit or credit leg.
 *
 * <p>Exactly one of {@code debitMinor} and {@code creditMinor} may be non-zero. A leg with both, or
 * neither, is malformed — caught in the constructor so a bad posting cannot reach the database.
 */
public record LedgerLeg(LedgerAccount account, long debitMinor, long creditMinor) {

  public LedgerLeg {
    if (debitMinor < 0 || creditMinor < 0) {
      throw new IllegalArgumentException("Ledger amounts cannot be negative");
    }
    if (debitMinor == 0 && creditMinor == 0) {
      throw new IllegalArgumentException("A ledger leg must be either a debit or a credit");
    }
    if (debitMinor > 0 && creditMinor > 0) {
      throw new IllegalArgumentException("A ledger leg cannot be both a debit and a credit");
    }
  }

  public static LedgerLeg debit(LedgerAccount account, long amountMinor) {
    return new LedgerLeg(account, amountMinor, 0);
  }

  public static LedgerLeg credit(LedgerAccount account, long amountMinor) {
    return new LedgerLeg(account, 0, amountMinor);
  }

  public long signedAmount() {
    return account.isDebitNormal() ? debitMinor - creditMinor : creditMinor - debitMinor;
  }
}
