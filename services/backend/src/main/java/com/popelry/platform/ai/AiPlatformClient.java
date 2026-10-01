package com.popelry.platform.ai;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;

/**
 * The backend's side of the boundary with the AI platform.
 *
 * <p>The backend calls the AI platform, never the reverse, and the AI platform never calls back
 * into the backend's database. That single direction is what keeps the ownership rules honest: the
 * database has one writer, the machine-learning code has no write path, and a change to the ranking
 * engine cannot corrupt a booking.
 *
 * <p>Failures map to stable codes rather than propagating:
 *
 * <ul>
 *   <li>A provider outage inside the AI platform is a {@code 502 UPSTREAM_PROVIDER_ERROR}.
 *   <li>The AI platform being unreachable is a {@code 503 SERVICE_UNAVAILABLE}.
 *   <li>The AI platform refusing the request is passed through with its own code, because it knows
 *       more about why than we do.
 * </ul>
 *
 * <p>All three are 5xx and none of them are retried here. The AI platform already retries provider
 * calls with backoff; a second retry loop on this side would multiply the delay and turn a
 * two-second blip into a thirty-second hang for a customer who is watching a spinner.
 */
@Component
@EnableConfigurationProperties(AiPlatformProperties.class)
public class AiPlatformClient {

  private static final Logger log = LoggerFactory.getLogger(AiPlatformClient.class);
  private static final String INTERNAL_CALL_HEADER = "X-Internal-Call";

  private final RestClient http;

  public AiPlatformClient(AiPlatformProperties properties) {
    SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
    Duration timeout = Duration.ofSeconds(properties.getTimeoutSeconds());
    factory.setConnectTimeout((int) timeout.toMillis());
    factory.setReadTimeout((int) timeout.toMillis());

    this.http =
        RestClient.builder()
            .baseUrl(properties.getBaseUrl())
            .requestFactory(factory)
            .defaultHeader(INTERNAL_CALL_HEADER, properties.getInternalKey())
            .defaultHeader("Content-Type", MediaType.APPLICATION_JSON_VALUE)
            .build();
  }

  /** Classifies free text. Throws rather than returning a degraded result. */
  public IntakeResponse classify(IntakeRequest request) {
    try {
      IntakeResponse response =
          http.post()
              .uri("/internal/v1/intake")
              .body(request)
              .retrieve()
              .onStatus(
                  HttpStatusCode::is5xxServerError,
                  (req, res) -> {
                    throw new BusinessRuleException(
                        ErrorCode.UPSTREAM_PROVIDER_ERROR,
                        "The AI service could not classify this request");
                  })
              .onStatus(
                  HttpStatusCode::is4xxClientError,
                  (req, res) -> {
                    throw new BusinessRuleException(
                        ErrorCode.VALIDATION_ERROR, "The AI service rejected this request");
                  })
              .body(IntakeResponse.class);

      if (response == null) {
        throw new BusinessRuleException(
            ErrorCode.UPSTREAM_PROVIDER_ERROR, "The AI service returned no classification");
      }
      return response;
    } catch (ResourceAccessException unreachable) {
      // Connection refused, DNS failure or read timeout: "is the service running" rather than "is
      // the provider up". Kept distinct because the on-call runbook for each is different.
      log.error("AI platform unreachable", unreachable);
      throw new BusinessRuleException(
          ErrorCode.SERVICE_UNAVAILABLE, "The AI service is not reachable");
    }
  }

  /**
   * Ranks candidates.
   *
   * <p>Deliberately tolerant of a failure here. Classification is irreplaceable — without it we do
   * not know what the customer wants — but ranking is not: if the ranking engine is down, the
   * candidates are still there and can be returned in the database's own order. A degraded ordering
   * is a far better outcome than no experts at all.
   *
   * @return the ranking, or {@code null} when the engine could not be reached
   */
  public MatchResponse match(MatchRequest request) {
    try {
      return http.post()
          .uri("/internal/v1/match")
          .body(request)
          .retrieve()
          .onStatus(
              HttpStatusCode::isError,
              (req, res) -> {
                throw new BusinessRuleException(
                    ErrorCode.UPSTREAM_PROVIDER_ERROR, "The matching service failed");
              })
          .body(MatchResponse.class);
    } catch (BusinessRuleException | ResourceAccessException failed) {
      log.warn(
          "matching engine unavailable, falling back to database ordering: {}",
          failed.getMessage());
      return null;
    }
  }

  // ------------------------------------------------------------------ payloads

  @JsonInclude(JsonInclude.Include.NON_NULL)
  public record IntakeRequest(
      @JsonProperty("session_id") UUID sessionId,
      String text,
      String locale,
      String city,
      @JsonProperty("country_code") String countryCode,
      @JsonProperty("emergency_numbers") Map<String, String> emergencyNumbers) {}

  public record IntakeResponse(
      @JsonProperty("session_id") UUID sessionId,
      String intent,
      @JsonProperty("category_key") String categoryKey,
      @JsonProperty("subcategory_key") String subcategoryKey,
      String location,
      String language,
      String urgency,
      @JsonProperty("skills_required") List<String> skillsRequired,
      @JsonProperty("recommended_action") String recommendedAction,
      @JsonProperty("clarifying_questions") List<Map<String, Object>> clarifyingQuestions,
      @JsonProperty("ai_summary") String aiSummary,
      double confidence,
      @JsonProperty("safety") Safety safety,
      String disclosure,
      @JsonProperty("observability") Map<String, Object> observability) {

    /** The safety block from the pipeline. {@code escalation} is present only for an emergency. */
    public record Safety(
        @JsonProperty("flags") List<String> flags,
        @JsonProperty("escalation") Map<String, Object> escalation) {
      public boolean isEmergency() {
        return escalation != null && Boolean.TRUE.equals(escalation.get("detected"));
      }
    }
  }

  public record MatchRequest(
      @JsonProperty("requirement") Requirement requirement,
      @JsonProperty("candidates") List<Candidate> candidates,
      @JsonProperty("request_id") String requestId) {}

  @JsonInclude(JsonInclude.Include.NON_NULL)
  public record Requirement(
      @JsonProperty("skill_keys") List<String> skillKeys,
      String language,
      String urgency,
      @JsonProperty("country_code") String countryCode,
      String city,
      @JsonProperty("category_key") String categoryKey,
      @JsonProperty("budget_max_minor") Long budgetMaxMinor) {}

  public record Candidate(
      @JsonProperty("expert_id") String expertId,
      String name,
      String headline,
      @JsonProperty("skill_keys") List<String> skillKeys,
      @JsonProperty("skill_proficiency") Map<String, Integer> skillProficiency,
      @JsonProperty("languages") Map<String, String> languages,
      @JsonProperty("rating_avg") double ratingAvg,
      @JsonProperty("rating_count") int ratingCount,
      @JsonProperty("trust_score") double trustScore,
      @JsonProperty("response_rate") double responseRate,
      @JsonProperty("completed_consultations") int completedConsultations,
      @JsonProperty("price_per_minute_minor") Long pricePerMinuteMinor,
      String currency,
      String city,
      @JsonProperty("country_code") String countryCode,
      @JsonProperty("available_now") boolean availableNow,
      @JsonProperty("has_slots") boolean hasSlots,
      @JsonProperty("verification_status") String verificationStatus,
      @JsonProperty("category_keys") List<String> categoryKeys) {}

  public record MatchResponse(
      @JsonProperty("request_id") String requestId,
      @JsonProperty("ranked") List<Ranked> ranked,
      int considered,
      @JsonProperty("no_supply") boolean noSupply,
      List<String> notes,
      Map<String, Double> weights) {}

  public record Ranked(
      @JsonProperty("expert_id") String expertId,
      String name,
      String headline,
      double score,
      List<Component> components,
      List<String> reasons,
      List<String> warnings,
      @JsonProperty("available_now") boolean availableNow,
      @JsonProperty("price_per_minute_minor") Long pricePerMinuteMinor,
      String currency,
      String city,
      @JsonProperty("rating_avg") double ratingAvg,
      @JsonProperty("rating_count") int ratingCount,
      @JsonProperty("matched_skills") List<String> matchedSkills,
      @JsonProperty("missing_skills") List<String> missingSkills) {}

  public record Component(String name, double value, double weight, double contribution) {}
}
