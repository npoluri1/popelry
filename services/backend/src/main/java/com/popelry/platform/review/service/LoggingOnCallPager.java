package com.popelry.platform.review.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

/**
 * The local on-call adapter — Stage 8, item D1.
 *
 * <p>It writes the page to the log and reports success so the escalation path is exercised with no
 * paging account. A deployed environment overrides it by setting {@code popelry.paging.provider} and
 * supplying that adapter.
 */
@Service
@ConditionalOnProperty(
    name = "popelry.paging.provider",
    havingValue = "logging",
    matchIfMissing = true)
public class LoggingOnCallPager implements OnCallPager {

  private static final Logger log = LoggerFactory.getLogger(LoggingOnCallPager.class);

  @Override
  public String provider() {
    return "logging";
  }

  @Override
  public PageResult page(Page page) {
    log.error(
        "PAGE ON-CALL — {} complaint {} on booking {} (expert {})",
        page.severity(),
        page.complaintId(),
        page.bookingId(),
        page.expertId());
    return PageResult.delivered("logging");
  }
}
