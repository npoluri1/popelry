package com.popelry.platform.ai;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.popelry.platform.ai.repository.AiSessionRepository;
import com.popelry.platform.catalog.repository.CatalogRepository;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import com.popelry.platform.expert.repository.ExpertRepository;
import com.popelry.platform.expert.service.TrustScoreService;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * The intake flow, which is Stage 3's whole surface.
 *
 * <p>It runs in four steps, and the order matters:
 *
 * <ol>
 *   <li><b>Safety first, before anything else.</b> An emergency is decided by the AI platform's
 *       deterministic detector, and it halts the flow here — no candidates are gathered, no experts
 *       are ranked, and no booking is offered. Offering a paid consultation to someone whose house
 *       is on fire is the single worst thing this product could do.
 *   <li><b>Classify</b>, so we know what is being asked.
 *   <li><b>Gather candidates</b> from our own database, filtered to the customer's market.
 *   <li><b>Rank</b> them, in the AI platform, and explain the result.
 * </ol>
 *
 * <p>Note where the model sits: it decides what the request is <em>about</em> and nothing else. It
 * cannot choose an expert, cannot set a price, and cannot alter who is eligible. The keys it
 * returns are checked against the live catalogue before this method uses them, so a hallucinated
 * category narrows the candidate pool to nothing rather than inventing supply.
 */
@Service
public class IntakeService {

  private static final Logger log = LoggerFactory.getLogger(IntakeService.class);
  private static final int MAX_TEXT_LENGTH = 10_000;
  private static final int CANDIDATE_POOL = 60;
  private static final String PROMPT_VERSION = "intake.v1";

  private final AiPlatformClient ai;
  private final ExpertRepository experts;
  private final CatalogRepository catalog;
  private final AiSessionRepository sessions;
  private final ObjectMapper objectMapper;

  public IntakeService(
      AiPlatformClient ai,
      ExpertRepository experts,
      CatalogRepository catalog,
      AiSessionRepository sessions,
      ObjectMapper objectMapper) {
    this.ai = ai;
    this.experts = experts;
    this.catalog = catalog;
    this.sessions = sessions;
    this.objectMapper = objectMapper;
  }

  public IntakeView intake(
      UUID userId, String text, String locale, String countryCode, String city) {
    if (text == null || text.isBlank()) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR, "Tell us what you need help with");
    }
    if (text.length() > MAX_TEXT_LENGTH) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "Please describe the problem in " + MAX_TEXT_LENGTH + " characters or fewer");
    }

    String market =
        countryCode == null || countryCode.isBlank() ? "IN" : countryCode.trim().toUpperCase();
    String language = locale == null || locale.isBlank() ? "en" : locale.trim().toLowerCase();
    // Emergency numbers come from country_config, not from the client and not from a constant here.
    // A wrong emergency number is the most dangerous value this system can hold.
    Map<String, String> emergencyNumbers = emergencyNumbersFor(market);

    AiPlatformClient.IntakeResponse classified =
        ai.classify(
            new AiPlatformClient.IntakeRequest(
                null, text, language, city, market, emergencyNumbers));

    // --- 1. Emergency -----------------------------------------------------
    if (classified.safety() != null && classified.safety().isEmergency()) {
      log.warn("intake halted as emergency market={}", market);
      persist(userId, market, language, city, classified, null, null, List.of());
      throw new BusinessRuleException(
          ErrorCode.EMERGENCY_DETECTED,
          "This looks like an emergency. Please contact local emergency services now.",
          Map.of("escalation", classified.safety().escalation(), "disclosure", "ai_assistant"));
    }

    // --- 2. Resolve the classification against our own catalogue ----------
    UUID categoryId =
        Optional.ofNullable(classified.categoryKey())
            .flatMap(catalog::categoryByKey)
            .map(CatalogRepository.CategoryRow::id)
            .orElse(null);
    UUID subcategoryId = sessions.subcategoryIdByKey(classified.subcategoryKey());

    // Skills the model named that we recognise. An unrecognised skill is already dropped by the AI
    // platform's revalidator; this is the second check, against the same table the matcher reads.
    Map<String, UUID> skillIds = sessions.skillIdsByKey(classified.skillsRequired());
    List<String> knownSkills =
        classified.skillsRequired().stream().filter(skillIds::containsKey).toList();

    // --- 3. Candidates ----------------------------------------------------
    List<ExpertRepository.CandidateRow> candidates =
        experts.matchingCandidates(market, categoryId, CANDIDATE_POOL);

    // --- 4. Rank ----------------------------------------------------------
    AiPlatformClient.MatchResponse ranking =
        candidates.isEmpty()
            ? null
            : ai.match(
                new AiPlatformClient.MatchRequest(
                    new AiPlatformClient.Requirement(
                        knownSkills,
                        // Only enforce a language we are sure the customer wants to be served in.
                        // The detected language of the *message* is not the same as the language
                        // they want the consultation in, and enforcing it wrongly empties the list.
                        null,
                        classified.urgency(),
                        market,
                        city,
                        classified.categoryKey(),
                        null),
                    buildCandidates(market, candidates),
                    UUID.randomUUID().toString()));

    UUID sessionId =
        persist(userId, market, language, city, classified, categoryId, subcategoryId, knownSkills);

    return new IntakeView(
        sessionId,
        classified.intent(),
        classified.categoryKey(),
        classified.subcategoryKey(),
        classified.location() == null ? city : classified.location(),
        classified.language(),
        classified.urgency(),
        knownSkills,
        classified.recommendedAction(),
        classified.clarifyingQuestions() == null ? List.of() : classified.clarifyingQuestions(),
        classified.aiSummary(),
        classified.confidence(),
        classified.safety() == null ? List.of() : classified.safety().flags(),
        classified.observability() == null ? Map.of() : classified.observability(),
        // Mandatory: the customer always knows whether they are talking to AI or a person.
        "ai_assistant",
        toRanking(ranking, candidates));
  }

  // ------------------------------------------------------------------ ranking

  /**
   * The ranked list, or a degraded one when the ranking engine was unavailable.
   *
   * <p>The fallback is not silence. It returns the candidates in an order derived from the same
   * numbers the engine uses — available first, then trust, then rating — and says so in {@code
   * degraded: true}. A customer seeing an unranked list is a small problem; a customer seeing an
   * empty list because a sidecar was restarting is a lost booking.
   */
  private RankingView toRanking(
      AiPlatformClient.MatchResponse ranking, List<ExpertRepository.CandidateRow> candidates) {
    if (ranking != null) {
      List<RankedExpertView> ranked =
          ranking.ranked().stream()
              .map(
                  row ->
                      new RankedExpertView(
                          row.expertId(),
                          row.name(),
                          row.headline(),
                          row.score(),
                          row.components(),
                          row.reasons(),
                          row.warnings(),
                          row.availableNow(),
                          row.pricePerMinuteMinor(),
                          row.currency(),
                          row.city(),
                          row.ratingAvg(),
                          row.ratingCount(),
                          row.matchedSkills(),
                          row.missingSkills()))
              .toList();
      return new RankingView(
          ranked, ranking.considered(), ranking.noSupply(), false, ranking.weights());
    }

    List<ExpertRepository.CandidateRow> ordered = new ArrayList<>(candidates);
    ordered.sort(
        Comparator.comparing(ExpertRepository.CandidateRow::availableNow)
            .reversed()
            .thenComparing(
                Comparator.comparingDouble(ExpertRepository.CandidateRow::trustScore).reversed())
            .thenComparing(
                Comparator.comparingDouble(ExpertRepository.CandidateRow::ratingAvg).reversed())
            .thenComparing(row -> row.id().toString()));

    List<RankedExpertView> ranked =
        ordered.stream()
            .map(
                row ->
                    new RankedExpertView(
                        row.id().toString(),
                        row.displayName() == null ? "" : row.displayName(),
                        row.headline() == null ? "" : row.headline(),
                        row.trustScore(),
                        List.of(),
                        List.of("ranked by availability and reputation"),
                        List.of(
                            "the ranking engine was unavailable, so this order is not personalised"),
                        row.availableNow(),
                        row.pricePerMinuteMinor(),
                        row.currency(),
                        null,
                        row.ratingAvg(),
                        row.ratingCount(),
                        // Empty rather than guessed. In the degraded path no skill matching was
                        // performed, and inventing a "matched skills" list from the expert's own
                        // profile would claim a comparison that never happened.
                        List.of(),
                        List.of()))
            .toList();

    return new RankingView(ranked, ordered.size(), ordered.isEmpty(), true, Map.of());
  }

  // -------------------------------------------------------------- candidates

  /**
   * Builds the candidate payload for the ranking engine.
   *
   * <p>Skills and languages are fetched in two batched queries for the whole pool rather than one
   * query per expert. Sixty experts would otherwise be 121 round trips before the user sees
   * anything, which is the difference between a responsive flow and an obviously slow one.
   */
  private List<AiPlatformClient.Candidate> buildCandidates(
      String market, List<ExpertRepository.CandidateRow> candidates) {
    List<UUID> ids = candidates.stream().map(ExpertRepository.CandidateRow::id).toList();
    Map<UUID, List<ExpertRepository.ExpertSkillRow>> skillsByExpert = experts.skillsFor(ids);
    Map<UUID, List<ExpertRepository.ExpertLanguageRow>> languagesByExpert =
        experts.languagesFor(ids);
    Map<UUID, String> cityNames =
        experts.cityNames(
            candidates.stream()
                .map(ExpertRepository.CandidateRow::cityId)
                .filter(java.util.Objects::nonNull)
                .toList());

    List<AiPlatformClient.Candidate> payload = new ArrayList<>(candidates.size());
    for (ExpertRepository.CandidateRow row : candidates) {
      List<ExpertRepository.ExpertSkillRow> skills =
          skillsByExpert.getOrDefault(row.id(), List.of());
      Map<String, Integer> proficiency = new LinkedHashMap<>();
      skills.forEach(skill -> proficiency.put(skill.key(), skill.proficiencyLevel()));

      Map<String, String> languages = new LinkedHashMap<>();
      languagesByExpert
          .getOrDefault(row.id(), List.of())
          .forEach(language -> languages.put(language.languageCode(), language.fluency()));

      payload.add(
          new AiPlatformClient.Candidate(
              row.id().toString(),
              row.displayName() == null ? "" : row.displayName(),
              row.headline() == null ? "" : row.headline(),
              skills.stream().map(ExpertRepository.ExpertSkillRow::key).toList(),
              proficiency,
              languages,
              row.ratingAvg(),
              row.ratingCount(),
              // The same materialised-or-live rule as the search card, so the number the engine
              // ranks on is the number the customer sees.
              row.trustScore() > 0
                  ? row.trustScore()
                  : TrustScoreService.scoreOfMetrics(
                      new TrustScoreService.ExpertMetrics(
                          row.verificationStatus(),
                          row.ratingAvg(),
                          row.ratingCount(),
                          row.responseRate(),
                          row.completedConsultations(),
                          row.repeatCustomerRate(),
                          row.cancellationRate())),
              row.responseRate(),
              row.completedConsultations(),
              row.pricePerMinuteMinor(),
              row.currency(),
              row.cityId() == null ? null : cityNames.get(row.cityId()),
              row.countryCode(),
              row.availableNow(),
              row.hasSlots(),
              row.verificationStatus(),
              List.of()));
    }
    return payload;
  }

  // ------------------------------------------------------------- persistence

  /**
   * Writes the session and the customer's message.
   *
   * <p>Never allowed to fail the request. An intake that succeeded but could not be logged is a
   * monitoring gap; an intake that failed because logging failed is a customer who cannot get help
   * while the model was working perfectly. The gap is logged loudly instead.
   */
  private UUID persist(
      UUID userId,
      String market,
      String locale,
      String city,
      AiPlatformClient.IntakeResponse classified,
      UUID categoryId,
      UUID subcategoryId,
      List<String> knownSkills) {
    try {
      Map<String, UUID> skillIds = sessions.skillIdsByKey(knownSkills);
      UUID[] skillArray =
          knownSkills.stream()
              .map(skillIds::get)
              .filter(java.util.Objects::nonNull)
              .toArray(UUID[]::new);

      Number latency = (Number) classified.observability().getOrDefault("latency_ms", 0);
      Number tokensIn = (Number) classified.observability().getOrDefault("tokens_in", 0);
      Number tokensOut = (Number) classified.observability().getOrDefault("tokens_out", 0);
      Number cost = (Number) classified.observability().getOrDefault("cost_minor", 0);
      Object model = classified.observability().get("model");

      UUID sessionId =
          sessions.insertSession(
              userId,
              "TEXT",
              locale,
              market,
              city,
              classified.language(),
              classified.intent(),
              categoryId,
              subcategoryId,
              classified.urgency(),
              skillArray,
              classified.recommendedAction(),
              objectMapper.writeValueAsString(
                  Map.of(
                      "flags",
                      classified.safety() == null ? List.of() : classified.safety().flags(),
                      "notes",
                      classified.observability().getOrDefault("revalidation_notes", List.of()))),
              PROMPT_VERSION,
              model == null ? "unknown" : model.toString(),
              tokensIn == null ? 0 : tokensIn.intValue(),
              tokensOut == null ? 0 : tokensOut.intValue(),
              cost == null ? 0L : cost.longValue(),
              latency == null ? 0 : latency.intValue());

      sessions.insertMessage(sessionId, "SYSTEM", classified.aiSummary(), null);
      return sessionId;
    } catch (Exception loggingFailed) {
      log.error("could not record the intake session", loggingFailed);
      return UUID.randomUUID();
    }
  }

  private Map<String, String> emergencyNumbersFor(String market) {
    return catalog
        .country(market)
        .map(CatalogRepository.CountryRow::emergencyNumbersJson)
        .flatMap(
            json -> {
              try {
                return Optional.of(
                    objectMapper.readValue(
                        json,
                        objectMapper
                            .getTypeFactory()
                            .constructMapType(Map.class, String.class, String.class)));
              } catch (Exception unparseable) {
                log.error("country_config emergency numbers for {} are not valid JSON", market);
                return Optional.<Map<String, String>>empty();
              }
            })
        .orElse(Map.of());
  }

  private static UUID parseUuid(String value) {
    try {
      return UUID.fromString(value);
    } catch (IllegalArgumentException | NullPointerException notAUuid) {
      return null;
    }
  }

  // -------------------------------------------------------------------- views

  public record IntakeView(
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
      @JsonProperty("safety_flags") List<String> safetyFlags,
      @JsonProperty("observability") Map<String, Object> observability,
      String disclosure,
      @JsonProperty("matching") RankingView matching) {}

  public record RankingView(
      @JsonProperty("experts") List<RankedExpertView> experts,
      int considered,
      @JsonProperty("no_supply") boolean noSupply,
      /** True when the ranking engine was unreachable and the order is not personalised. */
      boolean degraded,
      Map<String, Double> weights) {}

  public record RankedExpertView(
      @JsonProperty("expert_id") String expertId,
      String name,
      String headline,
      double score,
      List<AiPlatformClient.Component> components,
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
}
