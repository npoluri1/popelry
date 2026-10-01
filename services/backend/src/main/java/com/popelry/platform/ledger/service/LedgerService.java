package com.popelry.platform.ledger.service;

import com.popelry.platform.ledger.domain.LedgerAccount;
import com.popelry.platform.ledger.domain.LedgerEntry;
import com.popelry.platform.ledger.domain.LedgerEntryType;
import com.popelry.platform.ledger.domain.LedgerLeg;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Service;

/**
 * Constructs balanced ledger postings for the money paths.
 *
 * <p>Non-negotiable rule 2: <b>the ledger is the source of truth.</b> Expert balances derive from
 * {@link LedgerAccount#EXPERT_PAYABLE} movements. They are never summed from the UI transaction
 * list or a denormalised counter column.
 *
 * <p>This class builds postings. It does not persist them — {@link LedgerPostingService} does that
 * inside a transaction, with the balance trigger as the backstop.
 */
@Service
public class LedgerService {

  /**
   * Captured consultation charge.
   *
   * <pre>
   *   CUSTOMER_PAYABLE   debit   2000   (INR 20.00)
   *   EXPERT_PAYABLE     credit  1400
   *   PLATFORM_REVENUE   credit   600
   * </pre>
   *
   * <p>Three legs, one for each destination of the money. Adding a fourth "clearing" leg here is
   * the classic way to get a balanced-looking charge that is actually unbalanced; the gateway cash
   * movement is settled separately in {@link #providerSettlement} and {@link #expertPayout}.
   */
  public LedgerEntry consultationCharge(
      UUID bookingId,
      UUID paymentId,
      long customerAmountMinor,
      long expertAmountMinor,
      String currency,
      java.time.Instant effectiveAt) {

    long platformAmount = customerAmountMinor - expertAmountMinor;
    if (platformAmount < 0) {
      throw new IllegalArgumentException(
          "Platform commission cannot be negative: customer %d < expert %d"
              .formatted(customerAmountMinor, expertAmountMinor));
    }
    requireNonNegative(customerAmountMinor, expertAmountMinor);
    if (customerAmountMinor == 0) {
      throw new IllegalArgumentException("A charge must be for a positive amount");
    }

    List<LedgerLeg> legs = new java.util.ArrayList<>();
    legs.add(LedgerLeg.debit(LedgerAccount.CUSTOMER_PAYABLE, customerAmountMinor));

    // Only non-zero legs. A 100% platform commission (expert earns nothing) and a
    // 100% expert share (platform earns nothing) are both legitimate pricing, and
    // LedgerLeg rejects a leg that is neither a debit nor a credit — so a zero leg
    // is a malformed entry, not a neutral one.
    if (expertAmountMinor > 0) {
      legs.add(LedgerLeg.credit(LedgerAccount.EXPERT_PAYABLE, expertAmountMinor));
    }
    if (platformAmount > 0) {
      legs.add(LedgerLeg.credit(LedgerAccount.PLATFORM_REVENUE, platformAmount));
    }

    return new LedgerEntry(
        UUID.randomUUID(),
        legs,
        currency,
        LedgerEntryType.CONSULTATION,
        bookingId,
        paymentId,
        null,
        effectiveAt);
  }

  /**
   * Settles collected funds out of the gateway clearing account once the provider confirms payout.
   *
   * <pre>
   *   PAYMENT_GATEWAY   debit   2000
   *   CUSTOMER_PAYABLE  credit  2000
   * </pre>
   */
  public LedgerEntry providerSettlement(
      UUID paymentId, long amountMinor, String currency, java.time.Instant effectiveAt) {
    requireNonNegative(amountMinor);
    return new LedgerEntry(
        UUID.randomUUID(),
        List.of(
            LedgerLeg.debit(LedgerAccount.PAYMENT_GATEWAY, amountMinor),
            LedgerLeg.credit(LedgerAccount.CUSTOMER_PAYABLE, amountMinor)),
        currency,
        LedgerEntryType.ADJUSTMENT,
        null,
        paymentId,
        null,
        effectiveAt);
  }

  /**
   * Expert payout.
   *
   * <pre>
   *   EXPERT_PAYABLE   debit   1400   (reduces what we owe)
   *   PAYMENT_GATEWAY  credit  1400   (money leaves the platform)
   * </pre>
   */
  public LedgerEntry expertPayout(
      UUID paymentId, long amountMinor, String currency, java.time.Instant effectiveAt) {
    requireNonNegative(amountMinor);
    return new LedgerEntry(
        UUID.randomUUID(),
        List.of(
            LedgerLeg.debit(LedgerAccount.EXPERT_PAYABLE, amountMinor),
            LedgerLeg.credit(LedgerAccount.PAYMENT_GATEWAY, amountMinor)),
        currency,
        LedgerEntryType.PAYOUT,
        null,
        paymentId,
        null,
        effectiveAt);
  }

  /**
   * Refund. A reversing entry — never an update or delete of the original.
   *
   * <pre>
   *   CUSTOMER_PAYABLE   credit  2000   (reverse of the charge's customer debit)
   *   EXPERT_PAYABLE     debit   1400   (reverse of the expert's share)
   *   PLATFORM_REVENUE   debit    600   (reverse of the commission)
   * </pre>
   *
   * <p>This is the exact mirror of {@link #consultationCharge}, which is what makes it balanced for
   * any split without recomputing the original. A partial refund simply splits proportionally: the
   * caller passes the expert's reversal, and the remainder comes out of platform revenue.
   *
   * <p>The cash movement (money leaving the gateway account) is a separate entry, mirroring how the
   * forward path separates settlement from the revenue-recognition charge.
   */
  public LedgerEntry refund(
      UUID bookingId,
      UUID paymentId,
      UUID refundId,
      long refundAmountMinor,
      long expertReversalMinor,
      String currency,
      java.time.Instant effectiveAt) {

    requireNonNegative(refundAmountMinor, expertReversalMinor);
    if (refundAmountMinor == 0) {
      throw new IllegalArgumentException("A refund must be for a positive amount");
    }
    if (expertReversalMinor > refundAmountMinor) {
      throw new IllegalArgumentException("Expert reversal cannot exceed the refund amount");
    }
    long platformReversal = refundAmountMinor - expertReversalMinor;

    List<LedgerLeg> legs = new java.util.ArrayList<>();
    legs.add(LedgerLeg.credit(LedgerAccount.CUSTOMER_PAYABLE, refundAmountMinor));

    // Only legs with a non-zero amount. A refund split entirely to one side is
    // ordinary — refunding out of platform commission alone is the common case —
    // and a zero-valued leg is rejected by LedgerLeg because a leg that is
    // neither a debit nor a credit is a malformed entry, not a neutral one.
    if (expertReversalMinor > 0) {
      legs.add(LedgerLeg.debit(LedgerAccount.EXPERT_PAYABLE, expertReversalMinor));
    }
    if (platformReversal > 0) {
      legs.add(LedgerLeg.debit(LedgerAccount.PLATFORM_REVENUE, platformReversal));
    }

    return new LedgerEntry(
        UUID.randomUUID(),
        legs,
        currency,
        LedgerEntryType.REFUND,
        bookingId,
        paymentId,
        refundId,
        effectiveAt);
  }

  private static void requireNonNegative(long... amounts) {
    for (long amount : amounts) {
      if (amount < 0) {
        throw new IllegalArgumentException("Ledger amount cannot be negative: " + amount);
      }
    }
  }
}
