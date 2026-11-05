package com.popelry.platform.wallet.service;

import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Promotional wallet — MVP showcase.
 *
 * <p>Two invariants carry this service:
 *
 * <p><b>The balance never goes negative</b> (a CHECK constraint plus validation, so neither a buggy
 * call nor a concurrent one can draw below zero), and <b>a top-up is idempotent</b>. The
 * idempotency is structural rather than best-effort: the wallet row is locked with {@code FOR
 * UPDATE} for the duration of the check-and-apply, so two racing requests with the same {@code
 * client_reference} serialise — the second one finds the committed entry and returns the balance as
 * it now stands instead of applying it again. The UNIQUE constraint on {@code (user_id,
 * client_reference)} is the backstop for anything that slips past the lock.
 *
 * <p>This wallet is promotional credit, not ledger money. Stage 5's double-entry ledger stays the
 * source of truth for bookings; nothing here writes to it.
 */
@Service
public class WalletService {

  /** Signup credit: ₹150 in India, S$30 in Singapore — the "first consultation free" hook. */
  public static final long SIGNUP_CREDIT_INR_MINOR = 15_000L;

  public static final long SIGNUP_CREDIT_SGD_MINOR = 3_000L;

  public static final long TOPUP_MIN_MINOR = 100L;

  public static final long TOPUP_MAX_MINOR = 1_000_000L;

  private static final int MAX_TRANSACTION_PAGE = 100;

  private static final org.slf4j.Logger log = LoggerFactory.getLogger(WalletService.class);

  private final JdbcTemplate jdbc;

  public WalletService(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  /** Current balance, creating the wallet with its signup credit on first read. */
  @Transactional
  public WalletView balance(UUID userId, String countryCode) {
    ensureWallet(userId, currencyFor(countryCode));
    return readBalance(userId);
  }

  /**
   * Applies a top-up. A replayed {@code clientReference} returns the current balance without
   * crediting again.
   */
  @Transactional
  public WalletView topup(
      UUID userId, String countryCode, long amountMinor, String clientReference) {
    if (amountMinor < TOPUP_MIN_MINOR || amountMinor > TOPUP_MAX_MINOR) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "amount_minor must be between " + TOPUP_MIN_MINOR + " and " + TOPUP_MAX_MINOR,
          Map.of("amount_minor", amountMinor));
    }
    String reference = clientReference == null ? "" : clientReference.trim();
    if (reference.length() < 8 || reference.length() > 80) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "client_reference must be 8-80 characters and is required for idempotent top-ups",
          Map.of("client_reference", clientReference));
    }

    ensureWallet(userId, currencyFor(countryCode));

    // Row lock: serialises check-and-apply for this wallet so a retried request
    // cannot double-credit. Released at commit.
    Long lockedBalance =
        jdbc.query(
            "SELECT balance_minor FROM wallets WHERE user_id = ? FOR UPDATE",
            rs -> rs.next() ? rs.getLong(1) : null,
            userId);
    if (lockedBalance == null) {
      throw new BusinessRuleException(ErrorCode.NOT_FOUND, "wallet not found", Map.of());
    }

    Integer existing =
        jdbc.query(
            "SELECT 1 FROM wallet_transactions WHERE user_id = ? AND client_reference = ?",
            rs -> rs.next() ? 1 : null,
            userId,
            reference);
    if (existing != null) {
      // Replayed request. The credit already landed; report the balance unchanged.
      return readBalance(userId);
    }

    String currency = currencyFor(countryCode);
    long newBalance = lockedBalance + amountMinor;
    jdbc.update(
        "UPDATE wallets SET balance_minor = ?, updated_at = now() WHERE user_id = ?",
        newBalance,
        userId);
    try {
      jdbc.update(
          "INSERT INTO wallet_transactions"
              + " (user_id, type, amount_minor, balance_after_minor, currency,"
              + " client_reference, description)"
              + " VALUES (?, 'TOPUP', ?, ?, ?, ?, ?)",
          userId,
          amountMinor,
          newBalance,
          currency,
          reference,
          "Wallet top-up");
    } catch (DataIntegrityViolationException collision) {
      // The UNIQUE backstop fired: another connection applied this reference after
      // the row lock was released (or under READ COMMITTED with an equivalent
      // interleaving). The UPDATE above already ran, so the tx rolls back here and
      // the caller's retry reads the committed balance. Surface as the platform's
      // concurrent-modification signal rather than swallowing it silently.
      log.warn(
          "wallet top-up reference collision user={} reference={}", userId, reference, collision);
      throw new BusinessRuleException(
          ErrorCode.CONCURRENT_MODIFICATION,
          "this top-up reference is already being processed",
          Map.of("client_reference", reference));
    }
    return readBalance(userId);
  }

  /**
   * Promotional payout for a programme (F6 referral rewards, and whatever comes after it).
   *
   * <p>Different from a top-up in the one way that matters: no money comes in and there is no
   * {@code client_reference} to replay, because the grant is made exactly once by the caller's own
   * idempotency — the referral row that pays it. {@code type} is validated here rather than trusted
   * from the call site, so a typo cannot write a row the CHECK constraint would refuse halfway
   * through a transaction that has already moved the balance.
   */
  @Transactional
  public void grant(
      UUID userId, String countryCode, long amountMinor, String type, String description) {
    if (amountMinor <= 0) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "grant amount must be positive",
          Map.of("amount_minor", amountMinor));
    }
    String grantType = type == null ? "" : type.trim();
    if (!grantType.equals("REFERRAL_REWARD") && !grantType.equals("ADJUSTMENT")) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR, "unsupported grant type", Map.of("type", grantType));
    }

    String currency = currencyFor(countryCode);
    ensureWallet(userId, currency);

    // Same lock discipline as the top-up: read the balance under FOR UPDATE so two
    // grants landing together cannot both write the same balance_after_minor.
    Long lockedBalance =
        jdbc.query(
            "SELECT balance_minor FROM wallets WHERE user_id = ? FOR UPDATE",
            rs -> rs.next() ? rs.getLong(1) : null,
            userId);
    if (lockedBalance == null) {
      throw new BusinessRuleException(ErrorCode.NOT_FOUND, "wallet not found", Map.of());
    }

    long newBalance = lockedBalance + amountMinor;
    jdbc.update(
        "UPDATE wallets SET balance_minor = ?, updated_at = now() WHERE user_id = ?",
        newBalance,
        userId);
    jdbc.update(
        "INSERT INTO wallet_transactions"
            + " (user_id, type, amount_minor, balance_after_minor, currency, description)"
            + " VALUES (?, ?, ?, ?, ?, ?)",
        userId,
        grantType,
        amountMinor,
        newBalance,
        currency,
        description == null ? "" : description);
  }

  /** Most recent entries first. The limit is capped so a caller cannot page the whole table. */
  @Transactional(readOnly = true)
  public List<TransactionView> transactions(UUID userId, Integer limit) {
    int page = limit == null ? 25 : Math.max(1, Math.min(limit, MAX_TRANSACTION_PAGE));
    return jdbc.query(
        "SELECT id, type, amount_minor, balance_after_minor, currency, description, created_at"
            + " FROM wallet_transactions WHERE user_id = ?"
            + " ORDER BY created_at DESC, id DESC LIMIT ?",
        (rs, rowNum) ->
            new TransactionView(
                java.util.UUID.fromString(rs.getString("id")),
                rs.getString("type"),
                rs.getLong("amount_minor"),
                rs.getLong("balance_after_minor"),
                rs.getString("currency"),
                rs.getString("description"),
                rs.getTimestamp("created_at").toInstant()),
        userId,
        page);
  }

  /** Creates the wallet with its signup credit if it does not exist yet. Idempotent. */
  private void ensureWallet(UUID userId, String currency) {
    long credit = currency.equals("SGD") ? SIGNUP_CREDIT_SGD_MINOR : SIGNUP_CREDIT_INR_MINOR;
    int inserted =
        jdbc.update(
            "INSERT INTO wallets (user_id, currency, balance_minor) VALUES (?, ?, ?)"
                + " ON CONFLICT (user_id) DO NOTHING",
            userId,
            currency,
            credit);
    if (inserted == 1) {
      jdbc.update(
          "INSERT INTO wallet_transactions"
              + " (user_id, type, amount_minor, balance_after_minor, currency, description)"
              + " VALUES (?, 'SIGNUP_CREDIT', ?, ?, ?, ?)",
          userId,
          credit,
          credit,
          currency,
          "Signup credit");
    }
  }

  private WalletView readBalance(UUID userId) {
    return jdbc.query(
        "SELECT currency, balance_minor FROM wallets WHERE user_id = ?",
        rs -> {
          if (!rs.next()) {
            throw new BusinessRuleException(ErrorCode.NOT_FOUND, "wallet not found", Map.of());
          }
          return new WalletView(rs.getString(1), rs.getLong(2));
        },
        userId);
  }

  private static String currencyFor(String countryCode) {
    return "SG".equalsIgnoreCase(countryCode) ? "SGD" : "INR";
  }

  public record WalletView(
      @com.fasterxml.jackson.annotation.JsonProperty("currency") String currency,
      @com.fasterxml.jackson.annotation.JsonProperty("balance_minor") long balanceMinor) {}

  public record TransactionView(
      @com.fasterxml.jackson.annotation.JsonProperty("id") UUID id,
      @com.fasterxml.jackson.annotation.JsonProperty("type") String type,
      @com.fasterxml.jackson.annotation.JsonProperty("amount_minor") long amountMinor,
      @com.fasterxml.jackson.annotation.JsonProperty("balance_after_minor") long balanceAfterMinor,
      @com.fasterxml.jackson.annotation.JsonProperty("currency") String currency,
      @com.fasterxml.jackson.annotation.JsonProperty("description") String description,
      @com.fasterxml.jackson.annotation.JsonProperty("created_at") java.time.Instant createdAt) {}
}
