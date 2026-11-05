package com.popelry.platform.retention;

import java.time.Duration;
import java.time.temporal.ChronoUnit;
import java.util.Map;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Retention configuration. Every value has a documented default in {@link RetentionDataset}, so an
 * environment that sets none of these still enforces the documented policy.
 *
 * <p>{@link #dryRun} defaults to true. A retention job's first failure mode is not a crash, it is a
 * successful delete of the wrong rows, so a deployment has to say {@code dry-run: false} on purpose
 * rather than discovering on day one that deleting is the default.
 */
@ConfigurationProperties(prefix = "popelry.retention")
public class RetentionProperties {

  /** Master switch. Off means the scheduler never runs and the manual endpoint refuses. */
  private boolean enabled = true;

  /** Report only; touch nothing. See the class note. */
  private boolean dryRun = true;

  /** Rows per statement. A sweep that locks a table for a minute is an outage, not a clean-up. */
  private int batchSize = 500;

  /** Hard ceiling on rows swept per dataset per run, so one job cannot run for hours. */
  private int maxRowsPerRun = 20_000;

  /**
   * Per-dataset overrides, keyed by {@link RetentionDataset} name. Values are days.
   *
   * <p>A value may only lengthen the documented period. Shortening retention is a legal decision,
   * and a legal decision does not belong in an environment variable that a deploy can change.
   */
  private Map<String, Integer> periodDays = Map.of();

  /**
   * Rows in a consultation with an open complaint or a pending refund request are exempt from the
   * message sweep. On by default and not configurable off: the evidence rule in {@code
   * COMPLIANCE_MATRIX.md} §7 outranks the retention clock on the days it matters.
   */
  private boolean preserveDisputedContent = true;

  public boolean isEnabled() {
    return enabled;
  }

  public void setEnabled(boolean enabled) {
    this.enabled = enabled;
  }

  public boolean isDryRun() {
    return dryRun;
  }

  public void setDryRun(boolean dryRun) {
    this.dryRun = dryRun;
  }

  public int getBatchSize() {
    return batchSize;
  }

  public void setBatchSize(int batchSize) {
    this.batchSize = batchSize;
  }

  public int getMaxRowsPerRun() {
    return maxRowsPerRun;
  }

  public void setMaxRowsPerRun(int maxRowsPerRun) {
    this.maxRowsPerRun = maxRowsPerRun;
  }

  public Map<String, Integer> getPeriodDays() {
    return periodDays;
  }

  public void setPeriodDays(Map<String, Integer> periodDays) {
    this.periodDays = periodDays == null ? Map.of() : Map.copyOf(periodDays);
  }

  public boolean isPreserveDisputedContent() {
    return preserveDisputedContent;
  }

  public void setPreserveDisputedContent(boolean preserveDisputedContent) {
    this.preserveDisputedContent = preserveDisputedContent;
  }

  public Duration batchSizeAsDuration() {
    return Duration.of(batchSize, ChronoUnit.SECONDS);
  }
}
