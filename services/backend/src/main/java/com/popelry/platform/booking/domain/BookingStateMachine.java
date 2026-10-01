package com.popelry.platform.booking.domain;

import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import java.util.EnumMap;
import java.util.EnumSet;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Component;

/**
 * Single source of truth for booking state transitions.
 *
 * <p>This is non-negotiable rule 1: <b>server decides, client requests.</b> A client may ask for a
 * transition. It can never assert one. No endpoint accepts a client-supplied state, and no code
 * path outside this class writes {@code Booking.state}.
 *
 * <p>Keeping the allow-map here rather than in the service means the legal transitions are readable
 * in one place and testable without Spring.
 */
@Component
public final class BookingStateMachine {

  private static final Map<BookingState, Set<BookingState>> ALLOWED =
      new EnumMap<>(BookingState.class);

  static {
    ALLOWED.put(
        BookingState.CREATED,
        EnumSet.of(BookingState.PENDING_PAYMENT, BookingState.CANCELLED, BookingState.EXPIRED));
    ALLOWED.put(
        BookingState.PENDING_PAYMENT,
        EnumSet.of(
            BookingState.PAID,
            BookingState.CANCELLED,
            BookingState.EXPIRED,
            BookingState.REFUNDED));
    ALLOWED.put(
        BookingState.PAID,
        EnumSet.of(
            BookingState.CONFIRMED,
            BookingState.CANCELLED,
            BookingState.REFUNDED,
            BookingState.NO_SHOW));
    ALLOWED.put(
        BookingState.CONFIRMED,
        EnumSet.of(
            BookingState.IN_PROGRESS,
            BookingState.CANCELLED,
            BookingState.REFUNDED,
            BookingState.NO_SHOW));
    ALLOWED.put(
        BookingState.IN_PROGRESS,
        EnumSet.of(
            BookingState.COMPLETED,
            BookingState.DISPUTED,
            BookingState.NO_SHOW,
            BookingState.REFUNDED));
    // A completed consultation can be refunded directly. It may also be disputed first, but the
    // refund is a money event that must not require a dispute to be raised as a precondition — the
    // refund path already posts the reversing entry, and forcing a dispute hop would be ceremony.
    ALLOWED.put(
        BookingState.COMPLETED,
        EnumSet.of(BookingState.REVIEWED, BookingState.DISPUTED, BookingState.REFUNDED));
    ALLOWED.put(BookingState.DISPUTED, EnumSet.of(BookingState.REFUNDED, BookingState.COMPLETED));

    // Terminal states. Empty sets are intentional: a cancelled booking is never resurrected.
    ALLOWED.put(BookingState.REVIEWED, EnumSet.noneOf(BookingState.class));
    ALLOWED.put(BookingState.CANCELLED, EnumSet.noneOf(BookingState.class));
    ALLOWED.put(BookingState.REFUNDED, EnumSet.noneOf(BookingState.class));
    ALLOWED.put(BookingState.NO_SHOW, EnumSet.noneOf(BookingState.class));
    ALLOWED.put(BookingState.EXPIRED, EnumSet.noneOf(BookingState.class));
  }

  public boolean canTransition(BookingState from, BookingState to) {
    if (from == null || to == null) {
      return false;
    }
    return ALLOWED.getOrDefault(from, Set.of()).contains(to);
  }

  /**
   * @throws BusinessRuleException if the transition is not permitted. The exception message names
   *     the current and requested states so client logs are diagnosable without a server round
   *     trip.
   */
  public void assertTransition(BookingState from, BookingState to) {
    if (!canTransition(from, to)) {
      throw new BusinessRuleException(
          ErrorCode.INVALID_STATE_TRANSITION,
          "Booking cannot transition from %s to %s".formatted(from, to),
          java.util.Map.of("current_state", String.valueOf(from), "requested", String.valueOf(to)));
    }
  }

  public Set<BookingState> allowedFrom(BookingState from) {
    return ALLOWED.getOrDefault(from, Set.of());
  }

  public boolean isTerminal(BookingState state) {
    return ALLOWED.getOrDefault(state, Set.of()).isEmpty();
  }
}
