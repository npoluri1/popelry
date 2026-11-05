package com.popelry.platform.retention;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.popelry.platform.common.error.BusinessRuleException;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * Stage 9, item E1 — the retention rules on their own.
 *
 * <p>Deliberately not a Spring test. The decisions worth being sure about — what a period is,
 * whether a configuration change is allowed, what "legal hold" means — have nothing to do with SQL,
 * and testing them through the database would make every assertion about a query plan rather than
 * about the policy.
 */
class RetentionPolicyTest {

  private static final Instant NOW = Instant.parse("2026-10-01T00:00:00Z");

  @Test
  @DisplayName("an unconfigured dataset still gets its documented period")
  void documentedPeriodIsTheDefault() {
    assertThat(RetentionPolicy.periodFor(RetentionDataset.MESSAGES, null))
        .isEqualTo(Duration.ofDays(365));
    assertThat(RetentionPolicy.periodFor(RetentionDataset.OTP_CHALLENGES, null))
        .isEqualTo(Duration.ofDays(30));
  }

  @Test
  @DisplayName("a configured period lengthens the default")
  void overrideApplies() {
    assertThat(RetentionPolicy.periodFor(RetentionDataset.MESSAGES, 540))
        .isEqualTo(Duration.ofDays(540));
  }

  @Test
  @DisplayName("an override is found under either case, so a lower-case YAML key is not ignored")
  void overrideLookupToleratesCase() {
    Map<String, Integer> lower = Map.of("messages", 540);
    Map<String, Integer> upper = Map.of("MESSAGES", 540);

    assertThat(RetentionPolicy.overrideFor(RetentionDataset.MESSAGES, lower)).isEqualTo(540);
    assertThat(RetentionPolicy.overrideFor(RetentionDataset.MESSAGES, upper)).isEqualTo(540);
    // And a key for a different dataset must not be picked up.
    assertThat(RetentionPolicy.overrideFor(RetentionDataset.ATTACHMENTS, lower)).isNull();
  }

  @Test
  @DisplayName("a period of zero or negative is refused rather than meaning 'delete everything'")
  void nonPositivePeriodIsRefused() {
    assertThatThrownBy(() -> RetentionPolicy.periodFor(RetentionDataset.MESSAGES, 0))
        .isInstanceOf(BusinessRuleException.class)
        .hasMessageContaining("positive");

    assertThatThrownBy(() -> RetentionPolicy.periodFor(RetentionDataset.MESSAGES, -1))
        .isInstanceOf(BusinessRuleException.class)
        .hasMessageContaining("positive");
  }

  @Test
  @DisplayName("a period longer than the ceiling is refused, so '999999' fails loudly")
  void absurdPeriodIsRefused() {
    assertThatThrownBy(() -> RetentionPolicy.periodFor(RetentionDataset.MESSAGES, 999_999))
        .isInstanceOf(BusinessRuleException.class)
        .hasMessageContaining(String.valueOf(RetentionPolicy.MAX_PERIOD_DAYS));
  }

  @Test
  @DisplayName("legal-hold datasets are never sweepable, whatever the period says")
  void legalHoldIsAbsolute() {
    for (RetentionDataset dataset : RetentionDataset.values()) {
      boolean held =
          switch (dataset) {
            case LEDGER_ENTRIES, PAYMENTS, REFUNDS, AUDIT_LOGS, CONSENTS -> true;
            default -> false;
          };
      assertThat(dataset.underLegalHold()).as("%s legal hold", dataset).isEqualTo(held);
      assertThat(RetentionPolicy.isSweepable(dataset)).as("%s sweepable", dataset).isEqualTo(!held);
    }
  }

  @Test
  @DisplayName("a legal-hold dataset cannot be given a period at all")
  void legalHoldDatasetsHaveNoPeriod() {
    assertThat(RetentionDataset.LEDGER_ENTRIES.defaultPeriodDays()).isZero();
    assertThat(RetentionDataset.CONSENTS.defaultPeriodDays()).isZero();
  }

  @Test
  @DisplayName("the cutoff is now minus the period")
  void cutoffIsRelative() {
    Instant cutoff = RetentionPolicy.cutoff(NOW, Duration.ofDays(30));
    assertThat(cutoff).isEqualTo(Instant.parse("2026-09-01T00:00:00Z"));
  }

  @Test
  @DisplayName("every dataset names a real action and carries a rationale")
  void everyDatasetIsDocumented() {
    for (RetentionDataset dataset : RetentionDataset.values()) {
      assertThat(dataset.table()).as("%s table", dataset).isNotBlank();
      assertThat(dataset.action()).as("%s action", dataset).isNotNull();
      assertThat(dataset.rationale())
          .as("%s rationale", dataset)
          .doesNotContain("null")
          .hasSizeGreaterThan(40);
    }
  }

  @Test
  @DisplayName("an anonymising dataset blanks content without deleting the row")
  void anonymiseClausesBlankContentOnly() {
    // Messages keep their place in the conversation; only the body goes.
    assertThat(RetentionService.anonymiseClause(RetentionDataset.MESSAGES))
        .isEqualTo("body = NULL, deleted_at = now()");

    // AI turns keep the redacted residue, which is the whole reason the column exists.
    assertThat(RetentionService.anonymiseClause(RetentionDataset.AI_MESSAGES))
        .isEqualTo("content = NULL")
        .doesNotContain("content_redacted");

    // A dataset with no clause must fail loudly rather than sweep with a blank replacement.
    assertThatThrownBy(() -> RetentionService.anonymiseClause(RetentionDataset.OTP_CHALLENGES))
        .isInstanceOf(IllegalStateException.class)
        .hasMessageContaining("OTP_CHALLENGES");
  }

  @Test
  @DisplayName("a token's clock stops at expiry, not at issue")
  void ageColumnFollowsValidity() {
    assertThat(RetentionService.ageColumn(RetentionDataset.REFRESH_TOKENS)).isEqualTo("expires_at");
    assertThat(RetentionService.ageColumn(RetentionDataset.EXPERT_DOCUMENTS))
        .isEqualTo("uploaded_at");
    assertThat(RetentionService.ageColumn(RetentionDataset.MESSAGES)).isEqualTo("created_at");
  }
}
