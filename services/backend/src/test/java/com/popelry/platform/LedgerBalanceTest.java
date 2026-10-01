package com.popelry.platform.ledger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import com.popelry.platform.ledger.domain.LedgerAccount;
import com.popelry.platform.ledger.domain.LedgerEntry;
import com.popelry.platform.ledger.domain.LedgerEntryType;
import com.popelry.platform.ledger.domain.LedgerLeg;
import com.popelry.platform.ledger.service.LedgerService;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;

/**
 * The ledger is non-negotiable rule 2: it is the source of truth for every balance.
 *
 * <p>Retrofitting double-entry onto live transactions is the most expensive mistake available in
 * this build, so the invariants are tested here rather than discovered in reconciliation.
 */
class LedgerBalanceTest {

  private final LedgerService ledger = new LedgerService();
  private final Instant now = Instant.parse("2026-01-15T10:00:00Z");

  @Nested
  @DisplayName("Structural invariants")
  class Structure {

    @Test
    @DisplayName("A leg cannot be both a debit and a credit")
    void leg_cannot_be_both_sides() {
      assertThatThrownBy(() -> new LedgerLeg(LedgerAccount.PLATFORM_REVENUE, 100, 100))
          .isInstanceOf(IllegalArgumentException.class)
          .hasMessageContaining("both a debit and a credit");
    }

    @Test
    @DisplayName("A leg must be one side or the other")
    void leg_must_have_a_side() {
      assertThatThrownBy(() -> new LedgerLeg(LedgerAccount.PLATFORM_REVENUE, 0, 0))
          .isInstanceOf(IllegalArgumentException.class)
          .hasMessageContaining("either a debit or a credit");
    }

    @Test
    @DisplayName("Amounts cannot be negative")
    void amounts_cannot_be_negative() {
      assertThatThrownBy(() -> LedgerLeg.debit(LedgerAccount.CUSTOMER_PAYABLE, -100))
          .isInstanceOf(IllegalArgumentException.class)
          .hasMessageContaining("negative");
    }

    @Test
    @DisplayName("An entry needs at least two legs")
    void entry_needs_two_legs() {
      List<LedgerLeg> single = List.of(LedgerLeg.debit(LedgerAccount.CUSTOMER_PAYABLE, 100));
      assertThatThrownBy(
              () ->
                  new LedgerEntry(
                      UUID.randomUUID(),
                      single,
                      "INR",
                      LedgerEntryType.CONSULTATION,
                      null,
                      null,
                      null,
                      now))
          .isInstanceOf(IllegalArgumentException.class)
          .hasMessageContaining("at least two legs");
    }

    @Test
    @DisplayName("Currency must be a 3-letter code")
    void currency_format_is_enforced() {
      List<LedgerLeg> legs =
          List.of(
              LedgerLeg.debit(LedgerAccount.CUSTOMER_PAYABLE, 100),
              LedgerLeg.credit(LedgerAccount.EXPERT_PAYABLE, 100));
      assertThatThrownBy(
              () ->
                  new LedgerEntry(
                      UUID.randomUUID(),
                      legs,
                      "RUPEE",
                      LedgerEntryType.CONSULTATION,
                      null,
                      null,
                      null,
                      now))
          .isInstanceOf(IllegalArgumentException.class)
          .hasMessageContaining("ISO 4217");
    }
  }

  @Nested
  @DisplayName("Balance enforcement")
  class Balance {

    @Test
    @DisplayName("An unbalanced entry is rejected at construction, not at commit")
    void unbalanced_is_rejected_immediately() {
      List<LedgerLeg> legs =
          List.of(
              LedgerLeg.debit(LedgerAccount.CUSTOMER_PAYABLE, 2000),
              LedgerLeg.credit(LedgerAccount.EXPERT_PAYABLE, 1400));

      assertThatThrownBy(
              () ->
                  new LedgerEntry(
                      UUID.randomUUID(),
                      legs,
                      "INR",
                      LedgerEntryType.CONSULTATION,
                      null,
                      null,
                      null,
                      now))
          .isInstanceOf(BusinessRuleException.class)
          .isInstanceOfSatisfying(
              BusinessRuleException.class,
              ex -> assertThat(ex.getCode()).isEqualTo(ErrorCode.LEDGER_IMBALANCE));
    }

    @Test
    @DisplayName("Every posting produced by the service balances")
    void service_postings_balance() {
      var charge =
          ledger.consultationCharge(UUID.randomUUID(), UUID.randomUUID(), 2000, 1400, "INR", now);
      var payout = ledger.expertPayout(UUID.randomUUID(), 1400, "INR", now);
      var settlement = ledger.providerSettlement(UUID.randomUUID(), 2000, "INR", now);
      var refund =
          ledger.refund(
              UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), 2000, 1400, "INR", now);

      for (var entry : List.of(charge, payout, settlement, refund)) {
        assertBalanced(entry);
      }
    }

    @Test
    @DisplayName("A partial refund balances and splits correctly")
    void partial_refund_balances() {
      // Half refunded, all of it coming out of platform commission.
      var entry =
          ledger.refund(
              UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), 1000, 0, "INR", now);
      assertBalanced(entry);
      assertThat(entry.totalMinor()).isEqualTo(1000);
    }

    @Test
    @DisplayName("An expert reversal cannot exceed the refund")
    void expert_reversal_cannot_exceed_refund() {
      assertThatThrownBy(
              () ->
                  ledger.refund(
                      UUID.randomUUID(),
                      UUID.randomUUID(),
                      UUID.randomUUID(),
                      1000,
                      1500,
                      "INR",
                      now))
          .isInstanceOf(IllegalArgumentException.class)
          .hasMessageContaining("cannot exceed");
    }

    @Test
    @DisplayName("A refund split entirely to one side carries no zero leg")
    void refund_omits_zero_legs() {
      // Both one-sided splits are ordinary: a goodwill refund comes entirely out
      // of commission (expert reversal 0), and a rare full expert reversal has no
      // commission to give back. Emitting a zero leg for the missing side is
      // rejected by LedgerLeg, which is why these are built conditionally.
      var platformOnly =
          ledger.refund(
              UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), 1000, 0, "INR", now);
      assertBalanced(platformOnly);
      assertThat(platformOnly.totalMinor()).isEqualTo(1000);
      assertThat(platformOnly.legs())
          .extracting(leg -> leg.account())
          .doesNotContain(LedgerAccount.EXPERT_PAYABLE);

      var expertOnly =
          ledger.refund(
              UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), 1000, 1000, "INR", now);
      assertBalanced(expertOnly);
      assertThat(expertOnly.totalMinor()).isEqualTo(1000);
      assertThat(expertOnly.legs())
          .extracting(leg -> leg.account())
          .doesNotContain(LedgerAccount.PLATFORM_REVENUE);
    }

    @Test
    @DisplayName("A zero-amount refund is rejected")
    void zero_refund_is_rejected() {
      // A no-op refund must not be posted. It would either fail the two-leg rule
      // or, worse, become a balanced entry that looks like a real refund in a
      // reconciliation report.
      assertThatThrownBy(
              () ->
                  ledger.refund(
                      UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), 0, 0, "INR", now))
          .isInstanceOf(IllegalArgumentException.class)
          .hasMessageContaining("positive");
    }
  }

  @Nested
  @DisplayName("Commission arithmetic")
  class Commission {

    @Test
    @DisplayName("A consultation charge splits into expert earning and platform revenue")
    void charge_splits_correctly() {
      var entry =
          ledger.consultationCharge(UUID.randomUUID(), UUID.randomUUID(), 2000, 1400, "INR", now);

      long expert = netFor(entry, LedgerAccount.EXPERT_PAYABLE);
      long platform = netFor(entry, LedgerAccount.PLATFORM_REVENUE);
      long customer = netFor(entry, LedgerAccount.CUSTOMER_PAYABLE);

      assertThat(expert).isEqualTo(1400);
      assertThat(platform).isEqualTo(600);
      assertThat(customer).isEqualTo(-2000); // debit-normal, so the payable is a debit
    }

    @Test
    @DisplayName("A negative commission is rejected")
    void negative_commission_is_rejected() {
      assertThatThrownBy(
              () ->
                  ledger.consultationCharge(
                      UUID.randomUUID(), UUID.randomUUID(), 1000, 1400, "INR", now))
          .isInstanceOf(IllegalArgumentException.class)
          .hasMessageContaining("cannot be negative");
    }

    @Test
    @DisplayName("A 100% commission leaves the expert with zero rather than failing")
    void full_commission_is_valid() {
      var entry =
          ledger.consultationCharge(UUID.randomUUID(), UUID.randomUUID(), 2000, 0, "INR", now);
      assertBalanced(entry);
      assertThat(netFor(entry, LedgerAccount.EXPERT_PAYABLE)).isZero();
      // No zero leg: the expert simply has no leg on this entry.
      assertThat(entry.legs())
          .extracting(leg -> leg.account())
          .doesNotContain(LedgerAccount.EXPERT_PAYABLE);
    }

    @Test
    @DisplayName("A 100% expert share leaves the platform with zero rather than failing")
    void zero_platform_commission_is_valid() {
      // The mirror case of a 100% commission. Early expert deals and internal
      // test bookings both produce this, so it has to post, not throw.
      var entry =
          ledger.consultationCharge(UUID.randomUUID(), UUID.randomUUID(), 2000, 2000, "INR", now);
      assertBalanced(entry);
      assertThat(netFor(entry, LedgerAccount.PLATFORM_REVENUE)).isZero();
      assertThat(entry.legs())
          .extracting(leg -> leg.account())
          .doesNotContain(LedgerAccount.PLATFORM_REVENUE);
    }

    @Test
    @DisplayName("A zero-amount charge is rejected")
    void zero_charge_is_rejected() {
      // A no-op charge must not post. It would either fail the two-leg rule or
      // become a balanced entry indistinguishable from a real one in reports.
      assertThatThrownBy(
              () ->
                  ledger.consultationCharge(UUID.randomUUID(), UUID.randomUUID(), 0, 0, "INR", now))
          .isInstanceOf(IllegalArgumentException.class)
          .hasMessageContaining("positive");
    }
  }

  @Test
  @DisplayName("Groups are unique, so posting twice creates two distinct transactions")
  void groups_are_unique() {
    var bookingId = UUID.randomUUID();
    var first = ledger.consultationCharge(bookingId, UUID.randomUUID(), 2000, 1400, "INR", now);
    var second = ledger.consultationCharge(bookingId, UUID.randomUUID(), 2000, 1400, "INR", now);

    // A booking may legitimately be charged more than once (fixed session plus
    // overrun). Balance is enforced per group, so each stands alone.
    assertThat(first.entryGroupId()).isNotEqualTo(second.entryGroupId());
    assertBalanced(first);
    assertBalanced(second);
  }

  private static void assertBalanced(LedgerEntry entry) {
    long debits = entry.legs().stream().mapToLong(LedgerLeg::debitMinor).sum();
    long credits = entry.legs().stream().mapToLong(LedgerLeg::creditMinor).sum();
    assertThat(debits)
        .as("debits equal credits for group %s", entry.entryGroupId())
        .isEqualTo(credits);
    assertThat(debits).as("group total is non-zero").isPositive();
  }

  /** Signed balance respecting each account's normal side. */
  private static long netFor(LedgerEntry entry, LedgerAccount account) {
    long total = 0;
    List<LedgerLeg> relevant = new ArrayList<>();
    for (LedgerLeg leg : entry.legs()) {
      if (leg.account() == account) {
        relevant.add(leg);
        total += leg.signedAmount();
      }
    }
    return relevant.isEmpty() ? 0 : total;
  }
}
