package com.popelry.platform.booking.service;

import com.popelry.platform.booking.domain.BookingState;
import com.popelry.platform.booking.repository.BookingRepository;
import com.popelry.platform.booking.repository.BookingRepository.BookingRow;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

/**
 * Sweeps stale bookings to {@code EXPIRED} — Stage 5's open item #7.
 *
 * <p>The state machine has allowed {@code CREATED → EXPIRED} and {@code PENDING_PAYMENT → EXPIRED}
 * since Stage 4, but nothing drove them on a timer: a booking abandoned before payment stayed open
 * forever, holding its expert's slot hostage and showing up in queues as work in flight. This class
 * is the driver.
 *
 * <p>Two independent windows, because the two states mean different things:
 *
 * <ul>
 *   <li><b>CREATED</b> — the customer never began payment at all. Short window (default 30
 *       minutes): the intent was never expressed, so the booking is noise after half an hour.
 *   <li><b>PENDING_PAYMENT</b> — payment was started but the provider never confirmed. Long window
 *       (default 24 hours): a slow provider webhook must never expire a booking whose payment lands
 *       late, and a captured payment after expiry is recoverable (the capture moves the booking to
 *       PAID through {@code markPaid}, which is a legal transition from PENDING_PAYMENT only — so
 *       expiry of a genuinely paid booking is the case the long window exists to make improbable).
 * </ul>
 *
 * <p>Every write goes through the compare-and-set {@code transition} with the expected from-state,
 * so a booking that moves between read and write is skipped, not overwritten. Each expiry is
 * audited as a SYSTEM action — the trail must show who expired a booking, and the answer is always
 * the platform itself.
 */
@Service
public class BookingExpirySweeper {

  private static final Logger log = LoggerFactory.getLogger(BookingExpirySweeper.class);

  private final BookingRepository bookings;
  private final com.popelry.platform.common.audit.AuditRepository audit;
  private final Duration createdMaxAge;
  private final Duration pendingPaymentMaxAge;

  public BookingExpirySweeper(
      BookingRepository bookings,
      com.popelry.platform.common.audit.AuditRepository audit,
      @Value("${popelry.booking.expiry.created-max-age:30m}") Duration createdMaxAge,
      @Value("${popelry.booking.expiry.pending-payment-max-age:24h}")
          Duration pendingPaymentMaxAge) {
    this.bookings = bookings;
    this.audit = audit;
    this.createdMaxAge = createdMaxAge;
    this.pendingPaymentMaxAge = pendingPaymentMaxAge;
  }

  /**
   * Every minute. Cheap by construction — two indexed queries that usually return nothing — and
   * frequent enough that an expired booking never lingers long enough to mislead.
   */
  @Scheduled(fixedDelayString = "PT60S", initialDelayString = "PT30S")
  public void sweep() {
    int created = expireStale(BookingState.CREATED, createdMaxAge);
    int pending = expireStale(BookingState.PENDING_PAYMENT, pendingPaymentMaxAge);
    if (created > 0 || pending > 0) {
      log.info("expired {} CREATED and {} PENDING_PAYMENT bookings", created, pending);
    }
  }

  /** Package-visible for tests: the same work, driven synchronously. */
  int expireStale(BookingState state, Duration maxAge) {
    Instant cutoff = Instant.now().minus(maxAge);
    List<BookingRow> stale = bookings.findByStateOlderThan(state, cutoff, 200);
    int expired = 0;
    for (BookingRow row : stale) {
      // Compare-and-set on the expected from-state: a booking that moved between the read above
      // and this write is skipped by the update returning 0, never overwritten.
      int updated = bookings.transition(row.id(), state, BookingState.EXPIRED, null, null, null);
      if (updated == 1) {
        expired++;
        auditExpiry(row);
      }
    }
    return expired;
  }

  /**
   * The audit row says SYSTEM because the actor is the platform. Fabricating a user id here would
   * make the trail lie about who ended the booking's life — the same rule the webhook capture path
   * follows.
   */
  private void auditExpiry(BookingRow row) {
    try {
      audit.record(
          null,
          "SYSTEM",
          "BOOKING_EXPIRED",
          "booking",
          row.id(),
          null,
          "{\"state\":\"EXPIRED\",\"by\":\"EXPIRY_SWEEPER\"}",
          null,
          null,
          null,
          null);
    } catch (RuntimeException auditFailed) {
      // The expiry itself is committed; a failed audit row must not roll it back, but it must be
      // loud — a booking whose expiry left no trail is a dispute waiting to happen.
      log.error("could not write audit row for expired booking {}", row.id(), auditFailed);
    }
  }
}
