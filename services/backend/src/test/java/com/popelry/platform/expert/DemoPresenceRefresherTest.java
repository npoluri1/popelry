package com.popelry.platform.expert;

import static org.assertj.core.api.Assertions.assertThat;

import com.popelry.platform.expert.service.DemoPresenceRefresher;
import com.popelry.platform.support.ApiTestSupport;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * The demo supply's presence, exercised against the real database.
 *
 * <p>The bug this guards is the quiet one: V7/V15 grant the demo experts a two-hour window at
 * migration time, it expires, and the landing page silently swaps a live directory for the
 * bundled seed — which reads to a visitor as "chat, audio and video are broken" because every
 * card then names a person no backend knows. The refresher must keep those windows in the
 * future, or the directory empties again the moment the timer's work lapses.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = "popelry.demo.presence-refresh=true")
class DemoPresenceRefresherTest extends ApiTestSupport {

  @Autowired private DemoPresenceRefresher refresher;

  @Autowired private JdbcTemplate jdbc;

  @Test
  @DisplayName("an expired demo window is re-asserted with a future one")
  void refreshReassertsExpiredDemoPresence() {
    // The demo supply must exist, or this test asserts nothing: V7 creates it, V15 marks it live.
    int demoExperts = jdbc.queryForObject(
        "SELECT count(*) FROM experts e JOIN users u ON u.id = e.user_id"
            + " WHERE u.email::text LIKE 'expert%@demo.popelry.in'"
            + " AND e.status = 'ACTIVE' AND e.verification_status = 'VERIFIED'"
            + " AND e.profile_published_at IS NOT NULL",
        Integer.class);
    assertThat(demoExperts).as("the V7 demo supply exists").isGreaterThan(0);

    // Expire every demo window — the state a stack is in two hours after migration.
    jdbc.update(
        "UPDATE experts e SET is_available_now = FALSE, available_until = NULL"
            + " FROM users u WHERE u.id = e.user_id"
            + " AND u.email::text LIKE 'expert%@demo.popelry.in'");
    assertThat(liveDemoCount()).as("expired means invisible to the directory").isZero();

    refresher.refresh();

    assertThat(liveDemoCount())
        .as("every demo expert is bookable again, not just the first tick's worth")
        .isEqualTo(demoExperts);
    // A flag without a future window is the exact shape of the bug: the search filter
    // requires available_until > now(), so only that counts as live.
    Integer futureWindows = jdbc.queryForObject(
        "SELECT count(*) FROM experts e JOIN users u ON u.id = e.user_id"
            + " WHERE u.email::text LIKE 'expert%@demo.popelry.in'"
            + " AND e.is_available_now AND e.available_until > now()",
        Integer.class);
    assertThat(futureWindows).isEqualTo(demoExperts);
  }

  @Test
  @DisplayName("the refresher never touches a real expert's presence")
  void refreshSkipsNonDemoExperts() {
    // A non-demo expert with an expired window must stay expired: production presence is
    // claimed by the expert, and a timer that speaks for them would be a lie in the data.
    jdbc.update(
        "UPDATE experts SET is_available_now = FALSE, available_until = NULL"
            + " WHERE user_id IN (SELECT id FROM users WHERE email::text"
            + " NOT LIKE 'expert%@demo.popelry.in') AND verification_status = 'VERIFIED'");

    refresher.refresh();

    Integer nonDemoLive = jdbc.queryForObject(
        "SELECT count(*) FROM experts e JOIN users u ON u.id = e.user_id"
            + " WHERE u.email::text NOT LIKE 'expert%@demo.popelry.in'"
            + " AND e.is_available_now AND e.available_until > now()",
        Integer.class);
    assertThat(nonDemoLive).as("no non-demo expert was granted presence").isZero();
  }

  private int liveDemoCount() {
    Integer count = jdbc.queryForObject(
        "SELECT count(*) FROM experts e JOIN users u ON u.id = e.user_id"
            + " WHERE u.email::text LIKE 'expert%@demo.popelry.in'"
            + " AND e.is_available_now AND e.available_until > now()",
        Integer.class);
    return count == null ? 0 : count;
  }
}
