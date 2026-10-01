package com.popelry.platform.ledger.domain;

import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * A balanced group of ledger legs — the unit the ledger is written in.
 *
 * <p>Balance is enforced in the constructor, not in the database. Failing fast at construction
 * means an unbalanced posting never becomes a half-written transaction, and the caller cannot
 * accidentally catch and continue past it.
 *
 * <p>Rows within a group share {@code entryGroupId}. The database additionally enforces balance
 * with a deferred constraint trigger. Belt and braces, because the ledger is the one place where a
 * partial write is unrecoverable without manual repair.
 */
public record LedgerEntry(
    UUID entryGroupId,
    List<LedgerLeg> legs,
    String currency,
    LedgerEntryType entryType,
    UUID bookingId,
    UUID paymentId,
    UUID refundId,
    Instant effectiveAt) {

  public LedgerEntry {
    if (legs == null || legs.size() < 2) {
      throw new IllegalArgumentException("A ledger entry needs at least two legs");
    }
    if (currency == null || currency.length() != 3) {
      throw new IllegalArgumentException("Currency must be an ISO 4217 3-letter code");
    }
    long debitTotal = legs.stream().mapToLong(LedgerLeg::debitMinor).sum();
    long creditTotal = legs.stream().mapToLong(LedgerLeg::creditMinor).sum();
    if (debitTotal != creditTotal) {
      throw new BusinessRuleException(
          ErrorCode.LEDGER_IMBALANCE,
          "Ledger entry is unbalanced: debits %d != credits %d".formatted(debitTotal, creditTotal),
          java.util.Map.of("debit_total", debitTotal, "credit_total", creditTotal));
    }
    legs = List.copyOf(legs);
  }

  public long totalMinor() {
    return legs.stream().mapToLong(LedgerLeg::debitMinor).sum();
  }
}
