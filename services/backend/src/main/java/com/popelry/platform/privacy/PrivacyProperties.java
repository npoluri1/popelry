package com.popelry.platform.privacy;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Data-subject request configuration.
 *
 * <p>Defaults live here rather than only in YAML so an environment that configures nothing still
 * enforces the documented window.
 */
@ConfigurationProperties(prefix = "popelry.privacy.dsar")
public class PrivacyProperties {

  /**
   * Days a data-subject request may remain open before it is overdue.
   *
   * <p>Thirty is the longest commonly cited statutory response window across the regimes in {@code
   * COMPLIANCE_MATRIX.md} §3, so it is the safe default: an environment that has not thought about
   * this gets the deadline that does not put it in breach.
   */
  private int dueAfterDays = 30;

  public int getDueAfterDays() {
    return dueAfterDays;
  }

  public void setDueAfterDays(int dueAfterDays) {
    this.dueAfterDays = dueAfterDays;
  }
}
