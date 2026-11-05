package com.popelry.platform.review.service;

/**
 * Review abuse signals — Stage 8, item D6.
 *
 * <p>The two ways review integrity is attacked are volume and repetition. Volume is handled by a
 * rate limit before the write ({@code RateLimitService.enforceReview}); repetition — one customer
 * reviewing many bookings of the same expert in a short window, the shape of a coordinated pile-on
 * or a self-dealing loop — is flagged for a human.
 *
 * <p><b>Flagged, not blocked, and never hidden.</b> A customer with several genuine consultations
 * with one expert is legitimate; suppressing their reviews would be the abuse. The signal is an
 * audit row an operator can act on, and it deliberately never touches the rating counters, so a
 * false positive costs a review of a queue item rather than a silenced customer.
 *
 * <p>Kept as a pure function so the threshold is assertable without a database, the same reason
 * {@code ConsultationMeter} is pure.
 */
public final class ReviewAbuseGuard {

  /** Reviews by one customer for one expert within a day before the pattern is flagged. */
  public static final int REPEAT_REVIEW_THRESHOLD = 3;

  private ReviewAbuseGuard() {}

  /**
   * @param reviewsInWindow reviews this customer already left for this expert in the last day
   */
  public static boolean isRepeatedBySameReviewer(int reviewsInWindow) {
    return reviewsInWindow >= REPEAT_REVIEW_THRESHOLD;
  }
}
