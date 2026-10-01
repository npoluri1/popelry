package com.popelry.platform.consultation.service;

import java.time.Duration;
import java.time.Instant;

/**
 * Server-authoritative consultation metering.
 *
 * <p>Non-negotiable rule 1 applied to money: <b>the client timer is display-only.</b> A client that
 * reports a 3-second consultation when the server observed 300 seconds would otherwise be a trivial
 * revenue exploit, and it is the kind of bug that gets found by an auditor rather than by a test.
 *
 * <p>Billing derives from server-observed timestamps exclusively. The client duration, if received
 * at all, is recorded for analytics and never for arithmetic.
 */
public final class ConsultationMeter {

  private ConsultationMeter() {}

  /**
   * @param startedAtServer set once, when the consultation is created
   * @param endedAtServer set once, when the consultation ends
   * @return metered duration, floored at zero and capped at {@code maxBillable} to bound a stuck
   *     session
   */
  public static long meteredSeconds(
      Instant startedAtServer, Instant endedAtServer, Duration maxBillable) {
    if (startedAtServer == null || endedAtServer == null) {
      throw new IllegalArgumentException("Both server timestamps are required for billing");
    }
    if (endedAtServer.isBefore(startedAtServer)) {
      // Clock skew or a bad write. Billing zero is safer than billing a negative duration.
      return 0L;
    }
    long seconds = Duration.between(startedAtServer, endedAtServer).toSeconds();
    long cap = maxBillable == null ? Long.MAX_VALUE : maxBillable.toSeconds();
    return Math.max(0L, Math.min(seconds, cap));
  }

  /**
   * Billed duration in whole minutes, rounded up.
   *
   * <p>Per-minute pricing conventionally charges the started minute. Rounding up is also what stops
   * sub-minute consults from being free — a customer who hangs up after 5 seconds still consumed an
   * expert's time.
   */
  public static long billableMinutes(long meteredSeconds) {
    return (meteredSeconds + 59) / 60;
  }
}
