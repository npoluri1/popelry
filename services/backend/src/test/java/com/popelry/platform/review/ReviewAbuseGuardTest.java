package com.popelry.platform.review;

import static org.assertj.core.api.Assertions.assertThat;

import com.popelry.platform.review.service.ReviewAbuseGuard;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** Stage 8, item D6 — the repetition signal, asserted without a database. */
class ReviewAbuseGuardTest {

  @Test
  @DisplayName("a repeated reviewer is flagged at the threshold, not before")
  void flagsAtThreshold() {
    assertThat(ReviewAbuseGuard.isRepeatedBySameReviewer(0)).isFalse();
    assertThat(
            ReviewAbuseGuard.isRepeatedBySameReviewer(ReviewAbuseGuard.REPEAT_REVIEW_THRESHOLD - 1))
        .isFalse();
    assertThat(ReviewAbuseGuard.isRepeatedBySameReviewer(ReviewAbuseGuard.REPEAT_REVIEW_THRESHOLD))
        .isTrue();
    assertThat(
            ReviewAbuseGuard.isRepeatedBySameReviewer(ReviewAbuseGuard.REPEAT_REVIEW_THRESHOLD + 5))
        .isTrue();
  }
}
