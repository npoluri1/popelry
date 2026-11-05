package com.popelry.platform.review.service;

import com.popelry.platform.booking.repository.BookingRepository;
import com.popelry.platform.booking.repository.BookingRepository.BookingRow;
import com.popelry.platform.common.audit.AuditRepository;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import com.popelry.platform.common.ratelimit.RateLimitService;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Reviews — Stage 8.
 *
 * <p>Anti-gaming rules, in the order a bad actor would try them:
 *
 * <ol>
 *   <li><b>Self-review</b> — refused by the database trigger {@code forbid_self_review} (V1) and by
 *       the identity check here; the expert on the booking cannot review it.
 *   <li><b>Duplicate</b> — the unique index on {@code (booking_id, customer_id)} makes it a
 *       constraint violation, surfaced as {@code 409}.
 *   <li><b>Review after refund</b> — a REFUNDED booking is not reviewable; the customer was made
 *       whole, and a 1-star on a refunded session is retaliation, not signal.
 *   <li><b>Review of a session that never happened</b> — only COMPLETED and REVIEWED bookings carry
 *       reviews, and only the customer who owns the booking writes them.
 * </ol>
 *
 * <p>Accepting the review moves the booking to REVIEWED — the state machine's terminal state — and
 * recomputes the expert's rating counters from the reviews table, which is where Stage 2's "ratings
 * are counters, not a review pipeline" gap closes.
 */
@Service
public class ReviewService {

  private static final Logger log = LoggerFactory.getLogger(ReviewService.class);

  private final BookingRepository bookings;
  private final JdbcTemplate jdbc;
  private final RateLimitService rateLimits;
  private final AuditRepository audit;

  public ReviewService(
      BookingRepository bookings,
      JdbcTemplate jdbc,
      RateLimitService rateLimits,
      AuditRepository audit) {
    this.bookings = bookings;
    this.jdbc = jdbc;
    this.rateLimits = rateLimits;
    this.audit = audit;
  }

  @Transactional
  public ReviewView create(
      UUID customerId,
      UUID bookingId,
      int expertise,
      int communication,
      int punctuality,
      int value,
      int overall,
      String comment) {
    BookingRow booking =
        bookings
            .findById(bookingId)
            .orElseThrow(
                () ->
                    new BusinessRuleException(
                        ErrorCode.NOT_FOUND,
                        "Booking not found",
                        Map.of("booking_id", bookingId.toString())));

    if (!booking.customerId().equals(customerId)) {
      throw new BusinessRuleException(
          ErrorCode.FORBIDDEN,
          "Only the customer on the booking can review it",
          Map.of("booking_id", bookingId.toString()));
    }

    String state = booking.state();
    // Refund is checked first, and explicitly, so it does not hide behind the generic state error.
    // A refunded booking is not merely "not completed" — the customer was made whole, and a review
    // on a refunded session is retaliation, not signal. The distinction is what the Stage 8 gate
    // asserts, so it must be its own branch rather than a consequence of the completed-booking
    // rule.
    if ("REFUNDED".equals(state)) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "A refunded booking cannot be reviewed",
          Map.of("booking_id", bookingId.toString(), "current_state", state));
    }
    if (!"COMPLETED".equals(state) && !"REVIEWED".equals(state)) {
      throw new BusinessRuleException(
          ErrorCode.INVALID_STATE_TRANSITION,
          "Only a completed consultation can be reviewed",
          Map.of("current_state", state));
    }

    for (int rating : new int[] {expertise, communication, punctuality, value, overall}) {
      if (rating < 1 || rating > 5) {
        throw new BusinessRuleException(
            ErrorCode.VALIDATION_ERROR, "Every rating is between 1 and 5");
      }
    }

    // Abuse control before the write. A scripted flood of reviews is the cheapest attack on an
    // expert's public rating; the limit is per user so spreading across experts does not help.
    rateLimits.enforceReview(customerId);

    UUID reviewId = UUID.randomUUID();
    try {
      jdbc.update(
          "INSERT INTO reviews (id, booking_id, customer_id, expert_id, expertise_rating,"
              + " communication_rating, punctuality_rating, value_rating, overall_rating, comment)"
              + " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
          reviewId,
          bookingId,
          customerId,
          booking.expertId(),
          expertise,
          communication,
          punctuality,
          value,
          overall,
          comment);
    } catch (org.springframework.dao.DataIntegrityViolationException duplicate) {
      throw new BusinessRuleException(
          ErrorCode.DUPLICATE_REQUEST,
          "This booking has already been reviewed",
          Map.of("booking_id", bookingId.toString()));
    }

    flagRepeatedReviewer(customerId, booking.expertId(), reviewId);

    // Accepting the review is the one legal path into REVIEWED, and it is derived from the
    // customer's own action rather than a client request to "mark reviewed".
    bookings.transition(
        bookingId,
        booking.stateEnum(),
        com.popelry.platform.booking.domain.BookingState.REVIEWED,
        null,
        null,
        null);

    recomputeExpertRating(booking.expertId());

    return new ReviewView(
        reviewId,
        bookingId,
        booking.expertId(),
        overall,
        averageOf(expertise, communication, punctuality, value, overall));
  }

  /**
   * Flags one customer reviewing one expert many times in a day. Never blocks and never hides — a
   * repeat customer is legitimate; the flag is a queue item for a human, not a decision made here.
   */
  private void flagRepeatedReviewer(UUID customerId, UUID expertId, UUID reviewId) {
    Integer recent =
        jdbc.queryForObject(
            "SELECT COUNT(*) FROM reviews WHERE customer_id = ? AND expert_id = ?"
                + " AND created_at >= now() - INTERVAL '1 day'",
            Integer.class,
            customerId,
            expertId);
    if (recent == null || !ReviewAbuseGuard.isRepeatedBySameReviewer(recent)) {
      return;
    }
    try {
      audit.record(
          customerId,
          "CUSTOMER",
          "REVIEW_ABUSE_FLAGGED",
          "review",
          reviewId,
          null,
          "{\"expert_id\":\"" + expertId + "\",\"reviews_in_window\":" + recent + "}",
          "same customer reviewed this expert " + recent + " times in a day",
          null,
          null,
          null);
    } catch (RuntimeException auditFailure) {
      log.warn(
          "could not record review abuse flag for review {}: {}",
          reviewId,
          auditFailure.getMessage());
    }
  }

  /** Rating counters come from the reviews table — the pipeline Stage 2 said was missing. */
  private void recomputeExpertRating(UUID expertId) {
    jdbc.update(
        "UPDATE experts e SET rating_avg = COALESCE((SELECT ROUND(AVG(overall_rating)::numeric, 2)"
            + " FROM reviews r WHERE r.expert_id = e.id AND r.hidden = FALSE), 0),"
            + " rating_count = (SELECT COUNT(*) FROM reviews r WHERE r.expert_id = e.id AND"
            + " r.hidden = FALSE) WHERE e.id = ?",
        expertId);
  }

  private static double averageOf(int... values) {
    double total = 0;
    for (int value : values) {
      total += value;
    }
    return Math.round(total / values.length * 100.0) / 100.0;
  }

  public record ReviewView(
      UUID id,
      @com.fasterxml.jackson.annotation.JsonProperty("booking_id") UUID bookingId,
      @com.fasterxml.jackson.annotation.JsonProperty("expert_id") UUID expertId,
      @com.fasterxml.jackson.annotation.JsonProperty("overall_rating") int overallRating,
      @com.fasterxml.jackson.annotation.JsonProperty("average_rating") double averageRating) {}
}
