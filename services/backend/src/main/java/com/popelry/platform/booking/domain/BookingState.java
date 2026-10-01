package com.popelry.platform.booking.domain;

/**
 * Booking lifecycle states.
 *
 * <p>The happy path runs CREATED to REVIEWED. Everything else is an alternative terminal or
 * intermediate state reached only by a server-side rule.
 */
public enum BookingState {
  CREATED,
  PENDING_PAYMENT,
  PAID,
  CONFIRMED,
  IN_PROGRESS,
  COMPLETED,
  REVIEWED,

  // Alternatives. Each is terminal except DISPUTED, which resolves to REFUNDED or COMPLETED.
  CANCELLED,
  REFUNDED,
  DISPUTED,
  NO_SHOW,
  EXPIRED
}
