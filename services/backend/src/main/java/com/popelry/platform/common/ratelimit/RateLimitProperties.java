package com.popelry.platform.common.ratelimit;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Abuse limits, bound from {@code popelry.rate-limit}.
 *
 * <p>The values were in {@code application.yml} long before this class existed, with nothing
 * reading them — the config described a control that had never been built. Binding them here is
 * what makes the file honest: a limit that is configured but unread is worse than no limit, because
 * it is reported as done.
 *
 * <p>Every limit is per subject per window and is deliberately coarse. This is abuse control, not
 * capacity planning: it exists to stop a single caller turning the free AI tier into our bill, not
 * to shape traffic. A prompt, precise limit is one that breaks a legitimate user on a shared
 * network (mobile carriers NAT thousands of subscribers behind one address), so the anonymous limit
 * is set where a real person will never reach it and a script will.
 */
@ConfigurationProperties(prefix = "popelry.rate-limit")
public class RateLimitProperties {

  /** Free-tier intake per IP per day. Sized for a person exploring, not a script. */
  private int anonymousIntakePerDay = 5;

  /** Intake per authenticated user per day. Higher because the caller is accountable. */
  private int authenticatedIntakePerDay = 50;

  /** Booking creations per user per hour. */
  private int bookingPerHour = 10;

  /** Chat messages per user per minute, across all conversations. */
  private int chatMessagesPerMinute = 60;

  /** Reviews per user per hour. Abuse control on the one write that moves a public rating. */
  private int reviewPerHour = 20;

  public int getAnonymousIntakePerDay() {
    return anonymousIntakePerDay;
  }

  public void setAnonymousIntakePerDay(int anonymousIntakePerDay) {
    this.anonymousIntakePerDay = anonymousIntakePerDay;
  }

  public int getAuthenticatedIntakePerDay() {
    return authenticatedIntakePerDay;
  }

  public void setAuthenticatedIntakePerDay(int authenticatedIntakePerDay) {
    this.authenticatedIntakePerDay = authenticatedIntakePerDay;
  }

  public int getBookingPerHour() {
    return bookingPerHour;
  }

  public void setBookingPerHour(int bookingPerHour) {
    this.bookingPerHour = bookingPerHour;
  }

  public int getChatMessagesPerMinute() {
    return chatMessagesPerMinute;
  }

  public void setChatMessagesPerMinute(int chatMessagesPerMinute) {
    this.chatMessagesPerMinute = chatMessagesPerMinute;
  }

  public int getReviewPerHour() {
    return reviewPerHour;
  }

  public void setReviewPerHour(int reviewPerHour) {
    this.reviewPerHour = reviewPerHour;
  }
}
