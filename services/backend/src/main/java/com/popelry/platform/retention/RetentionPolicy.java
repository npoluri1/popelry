package com.popelry.platform.retention;

import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Map;

/**
 * The retention rules, as pure functions. No database, no clock, no Spring.
 *
 * <p>Kept separate from {@link RetentionService} so the parts worth arguing about — what the period
 * is, whether a configuration change is allowed, what happens to a legal-hold table — can be tested
 * in milliseconds and read without a schema in view. The service is then only the part that turns a
 * decision into SQL.
 */
public final class RetentionPolicy {

  /**
   * Longest retention any dataset may be configured for.
   *
   * <p>Ten years, which is beyond any plausible reading of §4. It exists so {@code periodDays:
   * 999999} fails loudly in a deploy review instead of quietly meaning "forever", which is the
   * failure a retention policy cannot have.
   */
  public static final int MAX_PERIOD_DAYS = 3650;

  private RetentionPolicy() {}

  /**
   * The effective period for a dataset.
   *
   * <p>A legal-hold dataset has no period at all, and that is a different thing from having a
   * period of zero. {@link RetentionDataset} gives {@code LEDGER_ENTRIES}, {@code PAYMENTS}, {@code
   * REFUNDS}, {@code AUDIT_LOGS} and {@code CONSENTS} a default of {@code 0} precisely to say "no
   * clock runs on this table", so this method has to be able to return a zero-length period for
   * them without throwing.
   *
   * <p>It previously rejected {@code days <= 0} unconditionally, which meant {@code report()} threw
   * on the first RETAIN dataset it reached and the staff report returned 400 — the one screen a
   * compliance officer uses to show that the ledger is being kept. A policy check that breaks the
   * feature it documents is worse than no check.
   *
   * @param overrideDays the configured value, or {@code null} to use the documented default
   * @throws BusinessRuleException if a sweepable dataset's period is non-positive or longer than
   *     {@link #MAX_PERIOD_DAYS}, or if a legal-hold dataset has been given a period at all
   */
  public static Duration periodFor(RetentionDataset dataset, Integer overrideDays) {
    int days = overrideDays == null ? dataset.defaultPeriodDays() : overrideDays;

    if (dataset.underLegalHold()) {
      // Configuring an expiry for a table under legal hold is refused rather than ignored. Silently
      // discarding the value is the one failure mode this class explicitly exists to prevent, and
      // silently accepting it would suggest the hold is negotiable when it is not.
      if (days != 0) {
        throw new BusinessRuleException(
            ErrorCode.VALIDATION_ERROR,
            dataset.name() + " is under legal hold and cannot be given a retention period",
            Map.of("dataset", dataset.name(), "days", days));
      }
      return Duration.ZERO;
    }

    if (days <= 0) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "retention period must be a positive number of days",
          Map.of("dataset", dataset.name(), "days", days));
    }
    if (days > MAX_PERIOD_DAYS) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "retention period exceeds the maximum of " + MAX_PERIOD_DAYS + " days",
          Map.of("dataset", dataset.name(), "days", days, "max", MAX_PERIOD_DAYS));
    }
    return Duration.of(days, ChronoUnit.DAYS);
  }

  /** Rows older than this are due for the dataset's action. */
  public static Instant cutoff(Instant now, Duration period) {
    return now.minus(period);
  }

  /**
   * Whether a sweep may touch a dataset at all.
   *
   * <p>Returns false rather than throwing: a legal-hold table appearing in the report as "kept" is
   * the useful behaviour, and a run that aborted because the ledger is on the list would never
   * sweep anything at all.
   */
  public static boolean isSweepable(RetentionDataset dataset) {
    return !dataset.underLegalHold();
  }

  /**
   * Reads the override for a dataset out of a raw configuration map, tolerating either {@code
   * MESSAGES} or {@code messages}.
   *
   * <p>YAML keys are lower-case by convention and enum {@code name()} is upper-case, so a lookup
   * that only tried one of them would silently ignore a configured period — which is the worst
   * possible way for a configuration value to be ignored.
   */
  public static Integer overrideFor(RetentionDataset dataset, Map<String, Integer> periodDays) {
    if (periodDays == null || periodDays.isEmpty()) {
      return null;
    }
    Integer exact = periodDays.get(dataset.name());
    if (exact != null) {
      return exact;
    }
    return periodDays.get(dataset.name().toLowerCase(java.util.Locale.ROOT));
  }
}
