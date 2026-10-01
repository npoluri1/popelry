package com.popelry.platform.ledger.service;

import com.popelry.platform.ledger.domain.LedgerAccount;
import com.popelry.platform.ledger.domain.LedgerEntry;
import com.popelry.platform.ledger.domain.LedgerLeg;
import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/**
 * Persists ledger entries inside the caller's transaction.
 *
 * <p>The deferred balance trigger on {@code ledger_entries} (V1) is the backstop: it evaluates at
 * COMMIT, so a caller that commits an unbalanced posting fails the transaction rather than shipping
 * the imbalance. This class writes legs as given — it does not re-derive or "fix" amounts, because
 * the last place amounts should be recomputed is one line above the database.
 */
@Repository
public class LedgerPostingRepository {

  private static final String INSERT =
      "INSERT INTO ledger_entries (entry_group_id, account_code, debit_minor, credit_minor,"
          + " currency, entry_type, booking_id, payment_id, refund_id, effective_at)"
          + " VALUES (?, CAST(? AS VARCHAR(30)), ?, ?, ?, CAST(? AS VARCHAR(30)), ?, ?, ?, ?)";

  private final JdbcTemplate jdbc;

  public LedgerPostingRepository(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  public void post(LedgerEntry entry) {
    for (LedgerLeg leg : entry.legs()) {
      jdbc.update(
          INSERT,
          entry.entryGroupId(),
          leg.account().name(),
          leg.debitMinor(),
          leg.creditMinor(),
          entry.currency(),
          entry.entryType().name(),
          entry.bookingId(),
          entry.paymentId(),
          entry.refundId(),
          java.sql.Timestamp.from(entry.effectiveAt()));
    }
  }

  /** Sum of signed movements for one account, respecting the account's normal side. */
  public long signedBalance(LedgerAccount account, String currency) {
    Boolean debitNormal = account.isDebitNormal();
    String sum =
        Boolean.TRUE.equals(debitNormal)
            ? "COALESCE(SUM(debit_minor - credit_minor), 0)"
            : "COALESCE(SUM(credit_minor - debit_minor), 0)";
    Long balance =
        jdbc.queryForObject(
            "SELECT " + sum + " FROM ledger_entries WHERE account_code = ? AND currency = ?",
            Long.class,
            account.name(),
            currency);
    return balance == null ? 0L : balance;
  }

  /** Whether every account in the given currencies sums to zero across debits and credits. */
  public boolean isBalanced(List<String> currencies) {
    for (String currency : currencies) {
      Long imbalance =
          jdbc.queryForObject(
              "SELECT COALESCE(SUM(debit_minor - credit_minor), 0) FROM ledger_entries"
                  + " WHERE currency = ?",
              Long.class,
              currency);
      if (imbalance != null && imbalance != 0) {
        return false;
      }
    }
    return true;
  }
}
