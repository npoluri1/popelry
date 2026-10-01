package com.popelry.platform.review.service;

import java.util.UUID;

/**
 * On-call paging abstraction — Stage 8, item D1.
 *
 * <p>A CRITICAL complaint is not merely a row in a queue: a human needs to be told, now. The
 * transport (PagerDuty, Opsgenie, a Slack webhook, an SMS to the duty phone) is an operations
 * decision with credentials, so the platform pages through this interface and ships only a local
 * adapter. A production deployment supplies a real adapter as a bean and nothing here changes.
 *
 * <p>{@link #page} must not throw for an ordinary delivery failure. The complaint is already
 * recorded and the expert already suspended by the time this runs; a pager outage must not undo
 * either or hide them behind a 500 the reporter never needed to see. The caller logs the failure.
 */
public interface OnCallPager {

  /** Stable name recorded on the attempt, e.g. {@code logging}, {@code pagerduty}. */
  String provider();

  PageResult page(Page page);

  record Page(UUID complaintId, UUID bookingId, UUID expertId, String severity, String category) {}

  record PageResult(boolean delivered, String provider, String detail) {

    public static PageResult delivered(String provider) {
      return new PageResult(true, provider, null);
    }

    public static PageResult failed(String provider, String detail) {
      return new PageResult(false, provider, detail);
    }
  }
}
