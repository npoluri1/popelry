package com.popelry.platform.referral;

import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import com.popelry.platform.wallet.service.WalletService;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Referral programme — item F6.
 *
 * <p>One code per account, one attribution per account, and the reward lands in both wallets in the
 * same transaction that records the attribution. The money-path rules this service exists to keep:
 *
 * <ul>
 *   <li><b>You cannot refer yourself.</b> Checked here (so the caller gets a message rather than a
 *       stack trace) and again by {@code referrals_no_self_referral} in the schema.
 *   <li><b>An account is attributed once.</b> {@code referee_user_id} is UNIQUE, so a retry, a
 *       double tap or a parallel request credits once; the losers of that race are reported as
 *       {@code ALREADY_CLAIMED} instead of as an error, because from the caller's side nothing went
 *       wrong.
 *   <li><b>An unknown code is refused, not ignored.</b> Silently accepting a claim with no referrer
 *       would credit the referee and break the other side of the bargain.
 *   <li><b>The reward is granted once, by the row that records it.</b> {@code claim} is one
 *       transaction: insert the attribution, credit both wallets, mark it REWARDED. A failure
 *       anywhere rolls the whole thing back, so there is no state in which one party has been paid
 *       and the row says otherwise.
 * </ul>
 */
@Service
public class ReferralService {

  /** What the person who invited gets: ₹100, S$20. */
  public static final long REWARD_REFERRER_INR_MINOR = 10_000L;

  public static final long REWARD_REFERRER_SGD_MINOR = 2_000L;

  /** What the person who was invited gets: ₹50, S$10 — enough for the first consult. */
  public static final long REWARD_REFEREE_INR_MINOR = 5_000L;

  public static final long REWARD_REFEREE_SGD_MINOR = 1_000L;

  private static final org.slf4j.Logger log = LoggerFactory.getLogger(ReferralService.class);

  private final JdbcTemplate jdbc;

  private final WalletService wallets;

  public ReferralService(JdbcTemplate jdbc, WalletService wallets) {
    this.jdbc = jdbc;
    this.wallets = wallets;
  }

  /** What the signed-in caller sees on the referral screen. */
  public record SummaryView(
      String code,
      int invited,
      int rewarded,
      @com.fasterxml.jackson.annotation.JsonProperty("reward_minor") long rewardMinor,
      String currency,
      @com.fasterxml.jackson.annotation.JsonProperty("share_path") String sharePath) {}

  /** The receipt for a claim. {@code status} is {@code CLAIMED} or {@code ALREADY_CLAIMED}. */
  public record ClaimView(
      String status,
      String code,
      @com.fasterxml.jackson.annotation.JsonProperty("referee_reward_minor")
          long refereeRewardMinor,
      String currency) {}

  /**
   * The caller's code and tally.
   *
   * <p>Not {@code readOnly}: the first call for an account mints its code (see {@link #codeFor}),
   * and a read-only transaction would have that INSERT refused by the database — which is exactly
   * what the first draft did.
   */
  @Transactional
  public SummaryView summary(UUID userId, String countryCode) {
    String code = codeFor(userId);
    String currency = currencyFor(countryCode);

    Integer invited =
        jdbc.query(
            "SELECT count(*) FROM referrals WHERE referrer_user_id = ?",
            rs -> rs.next() ? rs.getInt(1) : 0,
            userId);
    Integer rewarded =
        jdbc.query(
            "SELECT count(*) FROM referrals WHERE referrer_user_id = ? AND status = 'REWARDED'",
            rs -> rs.next() ? rs.getInt(1) : 0,
            userId);
    Long reward =
        jdbc.query(
            "SELECT COALESCE(sum(referrer_reward_minor), 0) FROM referrals"
                + " WHERE referrer_user_id = ? AND status = 'REWARDED'",
            rs -> rs.next() ? rs.getLong(1) : 0L,
            userId);

    // The share path is a path on the public web app, not a URL with a host: the
    // app does not know which domain it will be served from, and a hard-coded
    // one is a link that works in staging and 404s in production.
    return new SummaryView(
        code,
        invited == null ? 0 : invited,
        rewarded == null ? 0 : rewarded,
        reward == null ? 0L : reward,
        currency,
        "/signup?ref=" + code);
  }

  /**
   * Attributes the caller to whoever owns {@code rawCode} and pays both sides.
   *
   * <p>Eligibility is deliberately narrow: the code must exist and must not be the caller's own.
   * Anything a future rule adds (minimum consult before the referrer is paid, a reward window)
   * hangs off the row's {@code status}, which is why the reward is a column rather than a side
   * effect.
   */
  @Transactional
  public ClaimView claim(UUID refereeId, String refereeCountryCode, String rawCode) {
    String code = rawCode == null ? "" : rawCode.trim().toUpperCase(Locale.ROOT);
    if (code.isEmpty() || code.length() > 24) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR, "code must be 1-24 characters", Map.of("code", code));
    }

    UUID referrerId =
        jdbc.query(
            "SELECT user_id FROM referral_codes WHERE code = ?",
            rs -> rs.next() ? (UUID) rs.getObject(1) : null,
            code);
    if (referrerId == null) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "That referral code is not recognised.",
          Map.of("code", code));
    }
    if (referrerId.equals(refereeId)) {
      // Not a mistake worth a 500: this is the single most common way to try the
      // programme, and the schema would refuse it anyway.
      throw new BusinessRuleException(
          ErrorCode.FORBIDDEN, "You cannot use your own referral code.", Map.of("code", code));
    }

    String currency = currencyFor(refereeCountryCode);
    if (claimed(refereeId)) {
      return new ClaimView("ALREADY_CLAIMED", code, 0L, currency);
    }

    long referrerReward = rewardReferrer(currencyFor(countryOf(referrerId)));
    long refereeReward = rewardReferee(currency);

    try {
      jdbc.update(
          "INSERT INTO referrals"
              + " (code, referrer_user_id, referee_user_id, currency,"
              + "  referrer_reward_minor, referee_reward_minor)"
              + " VALUES (?, ?, ?, ?, ?, ?)",
          code,
          referrerId,
          refereeId,
          currency,
          referrerReward,
          refereeReward);
    } catch (DataIntegrityViolationException race) {
      // A parallel claim for the same account won the UNIQUE index. That is not
      // a failure from here — the attribution exists, it is simply not ours.
      log.info("referral claim raced referee={} code={}", refereeId, code);
      return new ClaimView("ALREADY_CLAIMED", code, 0L, currency);
    }

    // One transaction: the row that records the reward is the row that pays it.
    // If either grant throws, the attribution above rolls back with it, so the
    // programme can never owe a reward it has no record of.
    wallets.grant(
        referrerId,
        countryOf(referrerId),
        referrerReward,
        "REFERRAL_REWARD",
        "Referral reward — " + code);
    wallets.grant(
        refereeId, refereeCountryCode, refereeReward, "REFERRAL_REWARD", "Signup reward — " + code);
    jdbc.update(
        "UPDATE referrals SET status = 'REWARDED', referrer_credited_at = now(),"
            + " referee_credited_at = now() WHERE referee_user_id = ?",
        refereeId);

    return new ClaimView("CLAIMED", code, refereeReward, currency);
  }

  /** Whether this account has already been attributed — the one-attribution rule. */
  private boolean claimed(UUID refereeId) {
    return Boolean.TRUE.equals(
        jdbc.query(
            "SELECT true FROM referrals WHERE referee_user_id = ?",
            rs -> rs.next() ? rs.getBoolean(1) : null,
            refereeId));
  }

  private String countryOf(UUID userId) {
    String country =
        jdbc.query(
            "SELECT country_code FROM users WHERE id = ?",
            rs -> rs.next() ? rs.getString(1) : null,
            userId);
    return country == null ? "IN" : country.trim();
  }

  /**
   * The caller's code, minted on first use.
   *
   * <p>Derived from the user id rather than random, so the same account always shows the same code
   * across devices and restarts without a lookup-by-owner index; the UNIQUE constraint on {@code
   * code} is the backstop if two ids ever hash to the same prefix, and the loop below is what turns
   * that collision into a retry instead of a duplicate.
   */
  public String codeFor(UUID userId) {
    String existing =
        jdbc.query(
            "SELECT code FROM referral_codes WHERE user_id = ?",
            rs -> rs.next() ? rs.getString(1) : null,
            userId);
    if (existing != null) return existing;

    String base = "POP" + sha256Hex(userId.toString()).substring(0, 8).toUpperCase(Locale.ROOT);
    for (int attempt = 0; attempt < 5; attempt++) {
      String candidate = attempt == 0 ? base : base + suffix(attempt);
      try {
        int inserted =
            jdbc.update(
                "INSERT INTO referral_codes (user_id, code) VALUES (?, ?)"
                    + " ON CONFLICT (user_id) DO NOTHING",
                userId,
                candidate);
        if (inserted == 1) return candidate;
      } catch (DataIntegrityViolationException collision) {
        // Another account owns this prefix. Try the next candidate.
        continue;
      }
      String raced =
          jdbc.query(
              "SELECT code FROM referral_codes WHERE user_id = ?",
              rs -> rs.next() ? rs.getString(1) : null,
              userId);
      if (raced != null) return raced;
    }
    throw new BusinessRuleException(
        ErrorCode.INTERNAL_ERROR, "could not issue a referral code", Map.of());
  }

  private static String suffix(int attempt) {
    return Integer.toHexString(0x1000 | attempt).substring(1).toUpperCase(Locale.ROOT);
  }

  private static String sha256Hex(String value) {
    try {
      MessageDigest digest = MessageDigest.getInstance("SHA-256");
      byte[] hash = digest.digest(value.getBytes(StandardCharsets.UTF_8));
      StringBuilder hex = new StringBuilder(hash.length * 2);
      for (byte b : hash) hex.append(String.format(Locale.ROOT, "%02x", b));
      return hex.toString();
    } catch (NoSuchAlgorithmException impossible) {
      // SHA-256 is mandated by every JVM this backend can run on.
      throw new IllegalStateException("SHA-256 unavailable", impossible);
    }
  }

  static String currencyFor(String countryCode) {
    return "SG".equalsIgnoreCase(countryCode) ? "SGD" : "INR";
  }

  static long rewardReferrer(String currency) {
    return "SGD".equals(currency) ? REWARD_REFERRER_SGD_MINOR : REWARD_REFERRER_INR_MINOR;
  }

  static long rewardReferee(String currency) {
    return "SGD".equals(currency) ? REWARD_REFEREE_SGD_MINOR : REWARD_REFEREE_INR_MINOR;
  }
}
