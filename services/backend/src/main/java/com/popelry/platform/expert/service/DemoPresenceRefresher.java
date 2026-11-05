package com.popelry.platform.expert.service;

import com.popelry.platform.expert.repository.ExpertRepository;
import java.time.Duration;
import java.time.Instant;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Keeps the demo supply visible on the landing page.
 *
 * <p>V7/V15 seed the demo experts with a two-hour presence window, and the window expires by
 * design — that is how the live flag behaves for real experts. But a showcase stack that sits
 * idle for an afternoon then answers {@code available_now=true} with an empty list, so every
 * client falls back to its bundled seed and the Chat/Audio/Video actions on the landing page
 * lead to profiles nobody can book. This timer re-asserts the demo window so the live directory
 * stays populated for as long as the stack runs.
 *
 * <p>Two hard boundaries keep this from leaking into production behaviour:
 *
 * <ol>
 *   <li>The bean exists only when {@code popelry.demo.presence-refresh=true}. The default in
 *       every deployed environment is {@code false}, so the class is not even instantiated there
 *       — real experts claim presence themselves through {@code /v1/experts/me/presence}, and no
 *       timer may speak for them.
 *   <li>The SQL is scoped to the demo identities ({@code expert%@demo.popelry.in}), verified,
 *       published and active. A real expert who happens to match the window logic cannot be
 *       touched, because the email domain filter excludes them.
 * </ol>
 */
@Component
@ConditionalOnProperty(name = "popelry.demo.presence-refresh", havingValue = "true")
public class DemoPresenceRefresher {

  private static final Logger log = LoggerFactory.getLogger(DemoPresenceRefresher.class);

  /** The same window V7 grants at migration time; V15 re-asserts it with the same value. */
  static final Duration DEMO_WINDOW = Duration.ofHours(2);

  private final ExpertRepository experts;

  public DemoPresenceRefresher(ExpertRepository experts) {
    this.experts = experts;
  }

  /**
   * Every minute, the same cadence as the booking sweeper. A shorter interval buys nothing — the
   * window is two hours — and a longer one risks a visible gap after {@code available_until}
   * passes and before the next tick lands.
   */
  @Scheduled(fixedDelayString = "PT60S", initialDelayString = "PT20S")
  public void refresh() {
    int refreshed = experts.refreshDemoPresence(Instant.now().plus(DEMO_WINDOW));
    if (refreshed > 0) {
      log.info("demo presence refreshed for {} experts", refreshed);
    }
  }
}
