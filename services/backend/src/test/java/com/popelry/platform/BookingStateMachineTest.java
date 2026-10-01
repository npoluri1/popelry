package com.popelry.platform.booking.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.LinkedHashSet;
import java.util.Set;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

/**
 * The booking state machine is non-negotiable rule 1: server decides, client requests.
 *
 * <p>These tests exist because a permissive transition map is the kind of bug that surfaces in
 * production as a customer receiving a refund they did not request, or a consultation billing
 * against a cancelled booking.
 */
class BookingStateMachineTest {

  private final BookingStateMachine machine = new BookingStateMachine();

  @Nested
  @DisplayName("Happy path")
  class HappyPath {

    @ParameterizedTest
    @EnumSource(
        value = BookingState.class,
        names = {"CREATED", "PENDING_PAYMENT", "PAID", "CONFIRMED", "IN_PROGRESS", "COMPLETED"})
    void each_hop_of_the_lifecycle_is_permitted(BookingState from) {
      BookingState expectedNext =
          switch (from) {
            case CREATED -> BookingState.PENDING_PAYMENT;
            case PENDING_PAYMENT -> BookingState.PAID;
            case PAID -> BookingState.CONFIRMED;
            case CONFIRMED -> BookingState.IN_PROGRESS;
            case IN_PROGRESS -> BookingState.COMPLETED;
            case COMPLETED -> BookingState.REVIEWED;
            default -> throw new IllegalStateException("not in the happy path");
          };

      assertThat(machine.canTransition(from, expectedNext))
          .as("%s -> %s", from, expectedNext)
          .isTrue();
    }
  }

  @Nested
  @DisplayName("Illegal transitions are rejected")
  class IllegalTransitions {

    @Test
    @DisplayName("A booking cannot skip payment")
    void cannot_skip_payment() {
      assertThatThrownBy(() -> machine.assertTransition(BookingState.CREATED, BookingState.PAID))
          .isInstanceOf(BusinessRuleException.class)
          .hasMessageContaining("CREATED")
          .hasMessageContaining("PAID");
    }

    @Test
    @DisplayName("A consultation cannot start before payment")
    void cannot_start_before_payment() {
      assertThat(machine.canTransition(BookingState.PENDING_PAYMENT, BookingState.IN_PROGRESS))
          .isFalse();
    }

    @Test
    @DisplayName("A terminal state is never resurrected")
    void terminal_states_are_final() {
      for (BookingState from :
          new BookingState[] {
            BookingState.CANCELLED,
            BookingState.REFUNDED,
            BookingState.NO_SHOW,
            BookingState.EXPIRED
          }) {
        assertThat(machine.isTerminal(from)).as("%s is terminal", from).isTrue();
        for (BookingState to : BookingState.values()) {
          assertThat(machine.canTransition(from, to))
              .as("%s -> %s must be impossible", from, to)
              .isFalse();
        }
      }
    }

    @Test
    @DisplayName("REVIEWED is terminal")
    void reviewed_is_final() {
      assertThat(machine.isTerminal(BookingState.REVIEWED)).isTrue();
      assertThat(machine.canTransition(BookingState.REVIEWED, BookingState.DISPUTED)).isFalse();
    }

    @Test
    @DisplayName("A self-transition is never valid")
    void no_self_transitions() {
      for (BookingState state : BookingState.values()) {
        assertThat(machine.canTransition(state, state)).as("%s -> %s", state, state).isFalse();
      }
    }

    @Test
    @DisplayName("Null states are rejected rather than defaulting")
    void null_is_rejected() {
      assertThat(machine.canTransition(null, BookingState.PAID)).isFalse();
      assertThat(machine.canTransition(BookingState.CREATED, null)).isFalse();
    }
  }

  @Nested
  @DisplayName("Dispute and refund paths")
  class DisputePaths {

    @Test
    @DisplayName("A dispute can only resolve to a refund or a completion")
    void dispute_resolution_is_bounded() {
      assertThat(machine.allowedFrom(BookingState.DISPUTED))
          .containsExactlyInAnyOrder(BookingState.REFUNDED, BookingState.COMPLETED);
    }

    @Test
    @DisplayName("A no-show can be raised before a consultation starts")
    void no_show_before_start() {
      assertThat(machine.canTransition(BookingState.CONFIRMED, BookingState.NO_SHOW)).isTrue();
      assertThat(machine.canTransition(BookingState.CREATED, BookingState.NO_SHOW)).isFalse();
    }
  }

  @Nested
  @DisplayName("Error contract")
  class ErrorContract {

    @Test
    @DisplayName("A rejected transition returns a stable error code and both state names")
    void rejected_transition_is_diagnosable() {
      assertThatThrownBy(
              () -> machine.assertTransition(BookingState.CREATED, BookingState.COMPLETED))
          .isInstanceOfSatisfying(
              BusinessRuleException.class,
              ex -> {
                assertThat(ex.getCode()).isEqualTo(ErrorCode.INVALID_STATE_TRANSITION);
                assertThat(ex.getDetails()).containsEntry("current_state", "CREATED");
                assertThat(ex.getDetails()).containsEntry("requested", "COMPLETED");
              });
    }

    @Test
    @DisplayName("A valid transition does not throw")
    void valid_transition_passes() {
      assertThatCode(() -> machine.assertTransition(BookingState.PAID, BookingState.CONFIRMED))
          .doesNotThrowAnyException();
    }
  }

  @Test
  @DisplayName("Every state is reachable from CREATED by some path")
  void no_orphaned_states() {
    // Guards against a state being added to the enum but never wired into the
    // allow-map, which would make it silently unreachable.
    //
    // Reachability is transitive. Checking only CREATED's direct successors is
    // wrong: PAID, CONFIRMED, IN_PROGRESS and COMPLETED are all several hops
    // away, and a test that only looked one hop out would report them as
    // orphaned. Breadth-first from CREATED is the real invariant.
    Set<BookingState> reached = new LinkedHashSet<>();
    Deque<BookingState> frontier = new ArrayDeque<>();
    frontier.add(BookingState.CREATED);

    while (!frontier.isEmpty()) {
      BookingState current = frontier.poll();
      if (!reached.add(current)) {
        continue;
      }
      frontier.addAll(machine.allowedFrom(current));
    }

    assertThat(reached)
        .as("every enum constant must be reachable by some transition path")
        .containsExactlyInAnyOrder(BookingState.values());
  }
}
