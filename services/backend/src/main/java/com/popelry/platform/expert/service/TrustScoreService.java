package com.popelry.platform.expert.service;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import com.popelry.platform.expert.repository.ExpertRepository;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;

/**
 * The supply-side trust score, out of 100.
 *
 * <p>Six components, each mapped to 0–1 and weighted. Two design decisions carry the weight:
 *
 * <ol>
 *   <li><b>The components are stored with the score, not just the total.</b> A score of 62 that
 *       cannot be explained is a support ticket, and the answer "the algorithm says so" is not one.
 *       Support can read the breakdown and say "your cancellations cost you 9 points".
 *   <li><b>Confidence is bounded by sample size.</b> An expert with a single 5-star rating has a
 *       rating of 5.0 and is not the best expert on the platform. Rating and completion components
 *       are scaled by how much evidence exists, so a new expert lands in the middle rather than at
 *       the top — which is both more honest and better for them, because being ranked first on one
 *       review produces one bad booking and then a collapse.
 * </ol>
 *
 * <p>The score is recomputed rather than incrementally adjusted. Incremental updates to a weighted
 * sum drift, and there is no way to audit a number that was adjusted in seven places.
 */
@Service
public class TrustScoreService {

  /**
   * Bumped whenever a weight or a curve changes. Stored rows identify which formula produced them.
   */
  public static final int SCORE_VERSION = 1;

  /**
   * The scale the score is expressed in.
   *
   * <p>Components are computed as fractions (0-1) because that is what makes a weight readable as a
   * weight. The score is out of 100 because that is what a person reads. The conversion happens in
   * exactly one place — {@link #scoreOf} — so the stored value, the API value and the breakdown's
   * total cannot disagree about which scale they are on.
   */
  public static final double MAX_SCORE = 100.0;

  /**
   * Weights, in one place, summing to 1.0.
   *
   * <p>Verification and rating dominate deliberately. Verification is the only component that
   * reflects something we checked ourselves; response rate and completion counts can be gamed by
   * accepting every request and never delivering.
   */
  private static final double W_VERIFICATION = 0.25;

  private static final double W_RATING = 0.25;
  private static final double W_RESPONSE_RATE = 0.15;
  private static final double W_COMPLETED = 0.15;
  private static final double W_REPEAT = 0.10;
  private static final double W_RELIABILITY = 0.10;

  /**
   * Reviews needed before the rating component counts fully.
   *
   * <p>Ten is not statistically meaningful either, but it is the point past which a single review
   * stops dominating. Below it the component is scaled linearly, which is the honest statement: we
   * have this much evidence.
   */
  private static final int RATING_CONFIDENCE_SAMPLE = 10;

  /** Consultations at which the completion component is considered fully earned. */
  private static final double COMPLETION_SATURATION = 20.0;

  private final ExpertRepository experts;
  private final ObjectMapper objectMapper;

  public TrustScoreService(ExpertRepository experts, ObjectMapper objectMapper) {
    this.experts = experts;
    this.objectMapper = objectMapper;
  }

  /**
   * Recomputes and stores the score for one expert.
   *
   * @return the stored score, rounded to two decimals
   */
  public double recompute(UUID expertId) {
    ExpertRepository.ExpertRow expert =
        experts
            .findById(expertId)
            .orElseThrow(
                () ->
                    new BusinessRuleException(
                        ErrorCode.NOT_FOUND, "No such expert", Map.of("expert_id", expertId)));

    List<Component> components = components(expert);
    double score = scoreOf(components);
    experts.saveTrustScore(expertId, score, SCORE_VERSION, toJson(components, score));
    return score;
  }

  /**
   * The final score, from a component breakdown.
   *
   * <p>Pure and public so the scale is defined once and can be asserted without a database.
   * Rounding happens only here, at the end: rounding each contribution accumulates error that shows
   * up as a total that does not equal the sum of the parts the UI displays.
   */
  public static double scoreOf(List<Component> components) {
    double raw = components.stream().mapToDouble(Component::contribution).sum() * MAX_SCORE;
    return Math.round(raw * 100.0) / 100.0;
  }

  /**
   * The component breakdown, before persistence.
   *
   * <p>Pure, so the weighting can be tested without a database — which matters because the failure
   * mode of a scoring function is not an exception, it is a slow drift in ranking that nobody
   * notices for a month.
   */
  public static List<Component> components(ExpertRepository.ExpertRow expert) {
    return components(
        new ExpertMetrics(
            expert.verificationStatus(),
            expert.ratingAvg(),
            expert.ratingCount(),
            expert.responseRate(),
            expert.completedConsultations(),
            expert.repeatCustomerRate(),
            expert.cancellationRate()));
  }

  /**
   * The same formula, over the columns a search result carries.
   *
   * <p>Extracted so the number on an expert card and the number on their profile page cannot
   * disagree. They are assembled from different queries — one row versus a page — and before this
   * the page recomputed live while the card read a stored value that is only written when a
   * verification decision or a publication happens.
   */
  public static List<Component> components(ExpertMetrics metrics) {
    List<Component> components =
        new ArrayList<>(6); // Verified identity is binary and is the one thing we know ourselves.
    double verification =
        switch (metrics.verificationStatus() == null ? "" : metrics.verificationStatus()) {
          case "VERIFIED" -> 1.0;
          case "PENDING" -> 0.5;
          default -> 0.0;
        };
    components.add(new Component("verification", verification, W_VERIFICATION));

    // Rating, discounted by how little evidence there is.
    double ratingValue = clamp(metrics.ratingAvg() / 5.0);
    double ratingConfidence =
        Math.min(1.0, metrics.ratingCount() / (double) RATING_CONFIDENCE_SAMPLE);
    components.add(new Component("rating", clamp(ratingValue * ratingConfidence), W_RATING));

    components.add(
        new Component("response_rate", clamp(metrics.responseRate() / 100.0), W_RESPONSE_RATE));

    // Logarithmic, because the difference between 0 and 2 consultations is enormous and the
    // difference between 200 and 202 is nothing. A linear curve makes the first week of an expert's
    // life look worthless and the second year look identical.
    double completed =
        metrics.completedConsultations() <= 0
            ? 0.0
            : clamp(
                Math.log10(1 + metrics.completedConsultations())
                    / Math.log10(1 + COMPLETION_SATURATION));
    components.add(new Component("completed", completed, W_COMPLETED));

    components.add(
        new Component("repeat_customers", clamp(metrics.repeatCustomerRate() / 100.0), W_REPEAT));

    components.add(
        new Component(
            "reliability", clamp(1.0 - metrics.cancellationRate() / 100.0), W_RELIABILITY));

    return components;
  }

  /** The score for a metrics snapshot, without persistence. */
  public static double scoreOfMetrics(ExpertMetrics metrics) {
    return scoreOf(components(metrics));
  }

  /**
   * The inputs the formula reads.
   *
   * <p>A named record rather than a parameter list: seven positional doubles in the same call site
   * is a bug waiting for the first reorder, and rating and repeat rate are both percentages that
   * would fail silently if swapped.
   */
  public record ExpertMetrics(
      String verificationStatus,
      double ratingAvg,
      int ratingCount,
      double responseRate,
      int completedConsultations,
      double repeatCustomerRate,
      double cancellationRate) {}

  /**
   * The stored breakdown for display, or the freshly computed one if nothing is stored yet.
   *
   * <p>The stored form is JSONB — a component set that changes shape should not need a migration,
   * and that is precisely the part of a trust score that changes. What is returned here is
   * <em>parsed into a typed list</em> rather than passed through as a string: a JSON string in a
   * response body has to be parsed by every client before it can be rendered, and each of them will
   * do it differently.
   */
  public TrustScoreView breakdown(ExpertRepository.ExpertRow expert) {
    return experts
        .trustScore(expert.id())
        .map(
            stored ->
                new TrustScoreView(
                    stored.score(),
                    stored.scoreVersion(),
                    parseComponents(stored.componentsJson(), expert),
                    stored.computedAt()))
        .orElseGet(
            () -> {
              List<Component> components = components(expert);
              return new TrustScoreView(
                  scoreOf(components),
                  SCORE_VERSION,
                  components.stream().map(TrustScoreService::toView).toList(),
                  null);
            });
  }

  /**
   * Reads the stored component list, falling back to a live computation if it cannot be read.
   *
   * <p>A stored breakdown is a cache, not the source of truth. If its shape is ever unreadable, the
   * profile still renders with a correct score computed from the expert's own columns — an unusable
   * cache should degrade to slower, never to broken.
   */
  private List<TrustComponent> parseComponents(String json, ExpertRepository.ExpertRow expert) {
    try {
      JsonNode root = objectMapper.readTree(json);
      JsonNode list = root.path("components");
      List<TrustComponent> parsed = new ArrayList<>(list.size());
      for (JsonNode node : list) {
        parsed.add(
            new TrustComponent(
                node.path("name").asText(),
                node.path("value").asDouble(),
                node.path("weight").asDouble(),
                node.path("contribution").asDouble()));
      }
      if (!parsed.isEmpty()) {
        return parsed;
      }
    } catch (JsonProcessingException unreadableCache) {
      // Fall through to the live computation below.
    }
    return components(expert).stream().map(TrustScoreService::toView).toList();
  }

  private static TrustComponent toView(Component component) {
    return new TrustComponent(
        component.name(),
        round(component.value()),
        component.weight(),
        round(component.contribution()));
  }

  private String toJson(List<Component> components, double total) {
    Map<String, Object> payload = new LinkedHashMap<>();
    payload.put("total", total);
    payload.put(
        "components",
        components.stream()
            .map(
                c ->
                    Map.of(
                        "name", c.name(),
                        "value", round(c.value()),
                        "weight", c.weight(),
                        "contribution", c.contribution()))
            .toList());
    try {
      return objectMapper.writeValueAsString(payload);
    } catch (JsonProcessingException e) {
      // Serialising four primitives cannot fail for a shape reason. If it does, the bug is the
      // shape
      // and it should not take down a profile read, so the score is returned without its breakdown.
      return "{\"total\":" + total + ",\"components\":[]}";
    }
  }

  private static double clamp(double value) {
    if (Double.isNaN(value)) {
      return 0.0;
    }
    return Math.max(0.0, Math.min(1.0, value));
  }

  private static double round(double value) {
    return Math.round(value * 10000.0) / 10000.0;
  }

  /** One weighted input: the raw value, its weight, and the points it contributes. */
  public record Component(String name, double value, double weight) {
    public double contribution() {
      return value * weight;
    }
  }

  /**
   * The API shape of a score: the total, the formula version, and the breakdown.
   *
   * <p>{@code scoreVersion} is exposed because a score computed under older weights is not
   * comparable with a newer one, and a client caching scores should be able to tell.
   */
  public record TrustScoreView(
      double score,
      @JsonProperty("score_version") int scoreVersion,
      List<TrustComponent> components,
      @JsonProperty("computed_at") java.time.Instant computedAt) {}

  /**
   * One weighted input, in the shape the UI renders it: the raw value, its weight, and the points
   * it contributed. Exposing the contribution rather than only the value is what lets a support
   * agent answer "why is my score 62" without reimplementing the formula.
   */
  public record TrustComponent(String name, double value, double weight, double contribution) {}
}
