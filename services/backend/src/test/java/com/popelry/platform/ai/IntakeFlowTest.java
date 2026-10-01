package com.popelry.platform.ai;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.verify;

import com.fasterxml.jackson.databind.JsonNode;
import com.popelry.platform.ai.repository.AiSessionRepository;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import com.popelry.platform.support.ApiTestSupport;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.http.HttpStatus;

/**
 * Stage 3's exit gate, at the boundary the backend owns.
 *
 * <p>The AI platform is mocked here, and that is deliberate rather than a shortcut: what this side
 * is responsible for is the <em>orchestration</em> — halting on an emergency, assembling a real
 * candidate pool, passing the ranking through, degrading honestly when the engine is down, and
 * mapping failures to codes a client can branch on. The engine's own arithmetic is tested in Python
 * where it lives, and duplicating those assertions here would just be a slower way to test the same
 * function.
 *
 * <p>What is <em>not</em> mocked is the database. The candidate pool is built from the seeded demo
 * supply, so a broken seed or a wrong eligibility filter fails here rather than in production.
 */
class IntakeFlowTest extends ApiTestSupport {

  @MockBean private AiPlatformClient aiPlatform;

  @Autowired private AiSessionRepository sessions;

  @Test
  @DisplayName("an emergency halts the flow with 422 and the local emergency numbers")
  void emergencyHaltsTheFlow() {
    given(aiPlatform.classify(any()))
        .willReturn(
            intake(
                "emergency",
                null,
                "EMERGENCY",
                "EMERGENCY_GUIDANCE",
                new AiPlatformClient.IntakeResponse.Safety(
                    List.of("EMERGENCY_DETECTED"),
                    Map.of(
                        "detected",
                        true,
                        "country_code",
                        "IN",
                        "flow_halted",
                        true,
                        "message",
                        "This looks like an emergency.",
                        "contacts",
                        List.of(Map.of("service", "Police", "number", "112"))))));

    JsonNode response =
        post(
            "/v1/intake",
            Map.of("text", "my house is on fire", "country_code", "IN", "locale", "en"),
            null,
            HttpStatus.UNPROCESSABLE_ENTITY);

    assertThat(response.at("/error/code").asText()).isEqualTo("EMERGENCY_DETECTED");
    // The numbers travel with the error, sourced from country_config. A 422 with no numbers would
    // leave the client with nothing useful to show.
    JsonNode escalation = response.at("/error/details/escalation");
    assertThat(escalation.path("detected").asBoolean()).isTrue();
    assertThat(escalation.path("contacts").get(0).path("number").asText()).isEqualTo("112");

    // No ranking is attempted. The candidate pool is never even built — there is no expert to book.
    verify(aiPlatform, org.mockito.Mockito.never()).match(any());
  }

  @Test
  @DisplayName("a normal request returns ranked experts with the weights that produced the order")
  void rankedExpertsComeBackWithAnExplanation() {
    Registered customer = register("IN", "en");

    given(aiPlatform.classify(any()))
        .willReturn(
            intake(
                "build_ai_feature",
                "AI_TECHNOLOGY",
                "NORMAL",
                "HUMAN_EXPERT",
                new AiPlatformClient.IntakeResponse.Safety(List.of(), null)));

    // The engine's own response, shaped as it really is: components, reasons, warnings.
    given(aiPlatform.match(any()))
        .willAnswer(
            invocation -> {
              AiPlatformClient.MatchRequest request = invocation.getArgument(0);
              assertThat(request.candidates()).as("candidates were gathered").isNotEmpty();
              String best = request.candidates().get(0).expertId();
              return new AiPlatformClient.MatchResponse(
                  request.requestId(),
                  List.of(
                      new AiPlatformClient.Ranked(
                          best,
                          request.candidates().get(0).name(),
                          request.candidates().get(0).headline(),
                          92.5,
                          List.of(
                              new AiPlatformClient.Component("skill_fit", 0.9, 0.35, 0.315),
                              new AiPlatformClient.Component("trust", 1.0, 0.25, 0.25)),
                          List.of("covers all 2 skills needed", "speaks Telugu"),
                          List.of(),
                          true,
                          2000L,
                          "INR",
                          "Bengaluru",
                          4.9,
                          412,
                          List.of("python", "llm_agents"),
                          List.of())),
                  request.candidates().size(),
                  false,
                  List.of(),
                  Map.of(
                      "skill_fit",
                      0.35,
                      "trust",
                      0.25,
                      "availability",
                      0.15,
                      "language",
                      0.15,
                      "price",
                      0.1));
            });

    JsonNode response =
        post(
            "/v1/intake",
            Map.of(
                "text", "I need help with an LLM pipeline", "country_code", "IN", "locale", "en"),
            customer.accessToken(),
            HttpStatus.OK);

    JsonNode data = response.at("/data");
    assertThat(data.path("category_key").asText()).isEqualTo("AI_TECHNOLOGY");
    assertThat(data.path("matching").path("degraded").asBoolean()).isFalse();
    assertThat(data.path("matching").path("weights").path("skill_fit").asDouble()).isEqualTo(0.35);

    JsonNode top = data.path("matching").path("experts").get(0);
    assertThat(top.path("score").asDouble()).isEqualTo(92.5);
    assertThat(top.path("reasons").toString()).contains("Telugu");
    assertThat(top.path("missing_skills").size()).isZero();

    // The session is recorded, which is what makes cost-per-consultation auditable later.
    assertThat(sessions.countForUser(customer.userId())).isEqualTo(1);
  }

  @Test
  @DisplayName(
      "the candidate pool comes from the seeded supply, with skills and languages attached")
  void candidatesAreRealExpertsFromTheDatabase() {
    given(aiPlatform.classify(any()))
        .willReturn(
            intake(
                "career_help",
                "CAREER_EDUCATION",
                "NORMAL",
                "HUMAN_EXPERT",
                new AiPlatformClient.IntakeResponse.Safety(List.of(), null)));
    given(aiPlatform.match(any())).willReturn(null);

    post(
        "/v1/intake",
        Map.of("text", "I need interview preparation", "country_code", "IN", "locale", "en"),
        null,
        HttpStatus.OK);

    ArgumentCaptor<AiPlatformClient.MatchRequest> captor =
        ArgumentCaptor.forClass(AiPlatformClient.MatchRequest.class);
    verify(aiPlatform).match(captor.capture());
    List<AiPlatformClient.Candidate> candidates = captor.getValue().candidates();

    // Every candidate is verified, published and in the customer's market. These are hard filters
    // in
    // the engine too, but the pool must not contain anyone who would only be filtered later: a pool
    // of forty that ranks down to two is a pool that wasted everyone's time.
    assertThat(candidates).isNotEmpty();
    assertThat(candidates)
        .allSatisfy(
            candidate -> {
              assertThat(candidate.verificationStatus()).isEqualTo("VERIFIED");
              assertThat(candidate.countryCode()).isEqualTo("IN");
              assertThat(candidate.skillKeys()).as("skills travel with the candidate").isNotEmpty();
              assertThat(candidate.languages())
                  .as("languages travel with the candidate")
                  .isNotEmpty();
              assertThat(candidate.trustScore())
                  .as("a published, verified expert cannot score zero")
                  .isGreaterThan(0.0);
            });

    // The requirement is the revalidated classification, not raw model output.
    assertThat(captor.getValue().requirement().countryCode()).isEqualTo("IN");
    assertThat(captor.getValue().requestId()).isNotBlank();
  }

  @Test
  @DisplayName("an unreachable ranking engine degrades the order instead of emptying the list")
  void rankingEngineFailureDegradesRatherThanEmpties() {
    given(aiPlatform.classify(any()))
        .willReturn(
            intake(
                "plumbing",
                "HOME_SERVICES",
                "HIGH",
                "LOCAL_SERVICE",
                new AiPlatformClient.IntakeResponse.Safety(List.of(), null)));
    // `match` returning null is the client's documented failure mode: the engine was unreachable.
    given(aiPlatform.match(any())).willReturn(null);

    JsonNode response =
        post(
            "/v1/intake",
            Map.of("text", "burst pipe in the kitchen", "country_code", "IN", "locale", "en"),
            null,
            HttpStatus.OK);

    JsonNode matching = response.at("/data/matching");
    assertThat(matching.path("degraded").asBoolean()).isTrue();
    assertThat(matching.path("experts").size())
        .as("a customer still gets experts to look at")
        .isGreaterThan(0);
    assertThat(matching.path("experts").get(0).path("warnings").toString())
        .contains("ranking engine was unavailable");

    // The fallback order is the same first signal the engine uses — available first, then rating —
    // asserted as a property of the list rather than on a named expert, because seeding
    // availability
    // with a two-hour window means naming one would make this test time-dependent.
    JsonNode experts = matching.path("experts");
    for (int i = 1; i < experts.size(); i++) {
      JsonNode previous = experts.get(i - 1);
      JsonNode current = experts.get(i);
      if (previous.path("available_now").asBoolean()) {
        if (!current.path("available_now").asBoolean()) {
          continue; // available block ended, which is correct
        }
        assertThat(current.path("rating_avg").asDouble())
            .as("within the available block, rating does not increase")
            .isLessThanOrEqualTo(previous.path("rating_avg").asDouble());
      } else {
        assertThat(current.path("available_now").asBoolean())
            .as("an unavailable expert never precedes an available one")
            .isFalse();
      }
    }
    assertThat(matching.path("weights").isEmpty()).isTrue();
  }

  @Test
  @DisplayName("the AI platform being down is a 503 with a stable code, never a 500")
  void platformOutageIsA503() {
    given(aiPlatform.classify(any()))
        .willThrow(
            new BusinessRuleException(
                ErrorCode.SERVICE_UNAVAILABLE, "The AI service is not reachable"));

    JsonNode response =
        post(
            "/v1/intake",
            Map.of("text", "help me", "country_code", "IN", "locale", "en"),
            null,
            HttpStatus.SERVICE_UNAVAILABLE);

    assertThat(response.at("/error/code").asText()).isEqualTo("SERVICE_UNAVAILABLE");
  }

  @Test
  @DisplayName("an empty request is refused before any model call is made")
  void emptyTextIsRefused() {
    post(
        "/v1/intake",
        Map.of("text", "   ", "country_code", "IN", "locale", "en"),
        null,
        HttpStatus.BAD_REQUEST);
    verify(aiPlatform, org.mockito.Mockito.never()).classify(any());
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
