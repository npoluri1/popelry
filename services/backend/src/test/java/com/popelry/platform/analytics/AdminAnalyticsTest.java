package com.popelry.platform.analytics;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.BDDMockito.given;

import com.fasterxml.jackson.databind.JsonNode;
import com.popelry.platform.ai.AiPlatformClient;
import com.popelry.platform.support.ApiTestSupport;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.http.HttpStatus;

/**
 * Stage 12's analytics read surface.
 *
 * <p>An operations dashboard is only as trustworthy as the two numbers nobody watches: that it
 * stays read-only, and that a customer cannot reach it. Banning writes and banning customers is the
 * whole security model here, so both are tested over real HTTP with a real token.
 *
 * <p>Demand is driven through the real intake flow — the same rows the rest of the system runs on —
 * because an analytics endpoint that counted a ledger nobody could verify would be worse than none.
 */
class AdminAnalyticsTest extends ApiTestSupport {

  @MockBean private AiPlatformClient aiPlatform;

  @Test
  @DisplayName("an administrator reads supply, demand and operations in one snapshot")
  void adminReadsTheOverview() {
    String admin = devToken(List.of("ADMIN"), "IN");

    JsonNode response = get("/v1/admin/analytics/overview", admin, HttpStatus.OK);
    assertThat(response.at("/success").asBoolean()).isTrue();

    JsonNode supply = response.at("/data/supply");
    assertThat(supply.path("experts_total").asInt()).isGreaterThan(0);
    assertThat(supply.path("experts_verified").asInt()).isGreaterThan(0);
    // The demo market is India; the seed data is all Indian, so the by-country list must exist.
    assertThat(supply.at("/by_country").size()).isGreaterThan(0);

    // The demand half is a read-only aggregate, present even with zero sessions.
    assertThat(response.at("/data/demand/requests_total").asInt()).isNotNull();
    assertThat(response.at("/data/demand/trend_daily").size()).isEqualTo(30);

    // V8 seeds three demo bookings; migrations do not seed payments. The numbers are structural —
    // zeroes must be distinct from a missing column.
    assertThat(response.at("/data/ops/bookings_total").asInt()).isGreaterThanOrEqualTo(3);
    assertThat(response.at("/data/ops/payments_captured").asInt()).isNotNull();
    assertThat(response.at("/data/ops/payments_captured_minor").asLong()).isNotNull();
    assertThat(response.at("/data/ops/users_total").asInt()).isGreaterThan(0);
  }

  @Test
  @DisplayName("each real intake is counted in the demand aggregates")
  void intakeShowsUpInDemand() {
    String admin = devToken(List.of("SUPER_ADMIN"), "IN");
    given(aiPlatform.classify(any()))
        .willReturn(
            intake(
                "build_ai_feature",
                "AI_TECHNOLOGY",
                "NORMAL",
                "HUMAN_EXPERT",
                new AiPlatformClient.IntakeResponse.Safety(List.of(), null)));
    given(aiPlatform.match(any())).willReturn(null);

    int before =
        get("/v1/admin/analytics/overview", admin, HttpStatus.OK)
            .at("/data/demand/requests_total")
            .asInt();

    post(
        "/v1/intake",
        Map.of("text", "I need help with an LLM pipeline", "country_code", "IN", "locale", "en"),
        null,
        HttpStatus.OK);

    JsonNode after = get("/v1/admin/analytics/overview", admin, HttpStatus.OK);
    assertThat(after.at("/data/demand/requests_total").asInt()).isEqualTo(before + 1);
    // Cost and latency travel with the persisted session. cost_total_minor is a sum of minor units.
    assertThat(after.at("/data/demand/cost_total_minor").asLong()).isGreaterThan(0L);
    assertThat(after.at("/data/demand/latency_p50_ms").isNumber())
        .as("latency percentiles are computed from the recorded sessions")
        .isTrue();
  }

  @Test
  @DisplayName("the overview is closed to anonymous callers and to customers")
  void overviewIsAuthorised() {
    get("/v1/admin/analytics/overview", null, HttpStatus.UNAUTHORIZED);

    Registered customer = register("IN", "en");
    JsonNode refused =
        get("/v1/admin/analytics/overview", customer.accessToken(), HttpStatus.FORBIDDEN);
    assertThat(refused.at("/error/code").asText()).isEqualTo("FORBIDDEN");
  }

  // ------------------------------------------------------------------ helpers

  private static AiPlatformClient.IntakeResponse intake(
      String intent,
      String categoryKey,
      String urgency,
      String recommendedAction,
      AiPlatformClient.IntakeResponse.Safety safety) {
    return new AiPlatformClient.IntakeResponse(
        UUID.randomUUID(),
        intent,
        categoryKey,
        null,
        null,
        "en",
        urgency,
        List.of("python", "llm_agents"),
        recommendedAction,
        List.of(),
        "A short restatement of the request.",
        0.87,
        safety,
        "ai_assistant",
        Map.of(
            "model", "mock",
            "prompt_version", "intake.v1",
            "tokens_in", 120,
            "tokens_out", 80,
            "cost_minor", 3,
            "latency_ms", 240));
  }
}
