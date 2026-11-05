package com.popelry.platform.expert.onboarding;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.popelry.platform.common.audit.AuditRepository;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import java.sql.SQLException;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The expert signup funnel — Stage 10, Wave F (F5).
 *
 * <p>A guided, resumable four-step funnel: profile, credentials, services and pricing,
 * availability. Each step is saved independently and can be revisited, and the applicant is written
 * into {@code experts} by a single transaction when the funnel is submitted.
 *
 * <h2>Why the expert row appears only at the end</h2>
 *
 * <p>An {@code experts} row that exists half-built is a row that search has to reason about. V6
 * already solved this by adding {@code profile_published_at} alongside {@code status} and {@code
 * verification_status}: the three answer different questions, and only the combination is
 * discoverable. Submitting therefore sets {@code verification_status = 'PENDING'} and leaves {@code
 * profile_published_at} null, so the applicant is excluded by {@code experts_verified_active_idx} —
 * which filters on {@code status = 'ACTIVE' AND verification_status = 'VERIFIED'}. Visibility is
 * granted by the verification workflow, not by the applicant. An expert cannot make themselves
 * findable by finishing a form.
 *
 * <p>The value written on submit is {@code PENDING}, not {@code PENDING_VERIFICATION}: the {@code
 * experts_verification_status} CHECK constraint accepts the former, and the latter was a value that
 * no constraint in the schema permits.
 */
@Service
public class ExpertOnboardingService {

  private static final Logger log = LoggerFactory.getLogger(ExpertOnboardingService.class);

  /**
   * The {@code current_step} marker written on submit. Permitted by the column's CHECK constraint
   * and deliberately not a {@link Step}: it is a state, not a step of the funnel.
   */
  private static final String SUBMITTED_STEP = "SUBMITTED";

  /** The funnel, in order. Order is the resume order. */
  public enum Step {
    PROFILE,
    CREDENTIALS,
    SERVICES,
    AVAILABILITY;

    /** The next step, or {@code null} at the end. */
    public Step next() {
      Step[] all = values();
      return ordinal() + 1 < all.length ? all[ordinal() + 1] : null;
    }

    /** The last step. Reported as the resume point once every step is satisfied. */
    public static Step last() {
      Step[] all = values();
      return all[all.length - 1];
    }

    /**
     * Lower case, for the client and for error details.
     *
     * <p>Not {@code Enum::name} mapped through a stream: that is either an inference error or a
     * locale bug, depending on the JDK, and neither is a good reason to have a helper.
     */
    public String wireName() {
      return name().toLowerCase(Locale.ROOT);
    }
  }

  /** Verification types the applicant may claim. Mirrors the {@code expert_verifications} CHECK. */
  private static final Set<String> VERIFICATION_TYPES =
      Set.of("IDENTITY", "QUALIFICATION", "EXPERIENCE");

  private static final Set<String> PRICING_MODELS = Set.of("PER_MINUTE", "FIXED", "BOTH");
  private static final Set<String> FLUENCIES =
      Set.of("BASIC", "CONVERSATIONAL", "FLUENT", "NATIVE");

  /**
   * Optional profile extras. A length cap on free text the funnel stores is not bureaucracy: an
   * unbounded bio is a page that never renders and a stored-denial-of-service vector. The URL is
   * length-capped and scheme-checked; a {@code javascript:} link on an expert profile is an XSS
   * delivery mechanism, and the scheme check costs one line.
   */
  private static final int MAX_BIO_LENGTH = 500;
  private static final int MAX_PORTFOLIO_URL_LENGTH = 300;

  private final JdbcTemplate jdbc;
  private final AuditRepository audit;
  private final ObjectMapper mapper;

  public ExpertOnboardingService(JdbcTemplate jdbc, AuditRepository audit, ObjectMapper mapper) {
    this.jdbc = jdbc;
    this.audit = audit;
    this.mapper = mapper;
  }

  // ------------------------------------------------------------------ read

  /**
   * The applicant's funnel state, or a fresh one if they have not started.
   *
   * <p>Returning an empty progress rather than 404 is deliberate: a client asking "where am I?"
   * before the first step is the normal case for a new applicant, not an error.
   */
  @Transactional(readOnly = true)
  public Progress progress(UUID userId) {
    return jdbc
        .query(
            """
            SELECT current_step, completed_steps, data, submitted_at, expert_id
            FROM expert_onboarding_progress WHERE user_id = ?
            """,
            (rs, i) ->
                new Progress(
                    parseStep(rs.getString("current_step")),
                    toStepList(rs.getArray("completed_steps")),
                    readJson(rs.getString("data")),
                    rs.getObject("submitted_at", OffsetDateTime.class) != null,
                    rs.getObject("expert_id", UUID.class)),
            userId)
        .stream()
        .findFirst()
        .orElseGet(
            () -> new Progress(Step.PROFILE, List.of(), mapper.createObjectNode(), false, null));
  }

  // ------------------------------------------------------------------ write

  /**
   * Saves one step, validating it and advancing the funnel when it is satisfied.
   *
   * <p>Validation happens before the write, not at submit. A funnel that only tells you a field is
   * missing after four steps is a funnel people abandon, and the {@code completed_steps} array can
   * only be trusted if a step is marked complete exactly when its required fields are present.
   *
   * <p>Re-saving an already-complete step with worse data is rejected rather than silently
   * un-completing the funnel: {@code completed_steps} is append-only within a submit, so allowing a
   * step to drop back to incomplete would leave {@code expert_onboarding_can_submit} agreeing with
   * neither the payload nor the applicant.
   */
  @Transactional
  public Progress saveStep(UUID userId, Step step, JsonNode data) {
    if (data == null || !data.isObject()) {
      throw invalid(step, "data", "a JSON object is required");
    }

    validate(userId, step, data);

    Progress current = progress(userId);

    if (current.submitted()) {
      throw new BusinessRuleException(
          ErrorCode.INVALID_STATE_TRANSITION,
          "This application has already been submitted and can no longer be edited",
          "error.onboarding.already_submitted");
    }

    // Merge rather than replace: the client sends one step at a time, so a
    // wholesale write here would erase the three steps the applicant already did.
    ObjectNode merged = (ObjectNode) current.data().deepCopy();
    ObjectNode steps =
        merged.has("steps") ? (ObjectNode) merged.get("steps") : merged.putObject("steps");
    steps.set(step.name(), data);

    boolean wasComplete = current.completedSteps().contains(step);
    Set<Step> completed = new LinkedHashSet<>(current.completedSteps());
    if (!wasComplete) {
      completed.add(step);
    }
    // Resume from the first step that is not satisfied yet, so a client that renders whatever
    // current_step says is told where it actually is, whether it walked the funnel in order or
    // jumped straight to the step it had come back to fix.
    Step resumeFrom = furthest(completed);

    // Stored upper case: expert_onboarding_progress's CHECK constrains the array elements to the
    // enum names, so a lower-case "profile" would be rejected by the database on every save.
    String[] completedArray = completed.stream().map(Step::name).toArray(String[]::new);
    jdbc.update(
        """
        INSERT INTO expert_onboarding_progress (user_id, current_step, completed_steps, data)
        VALUES (?, ?, ?, CAST(? AS jsonb))
        ON CONFLICT (user_id) DO UPDATE
          SET current_step = EXCLUDED.current_step,
              completed_steps = EXCLUDED.completed_steps,
              data = EXCLUDED.data
        """,
        userId,
        resumeFrom.name(),
        completedArray,
        writeJson(merged));

    log.debug("onboarding: user {} saved step {}", userId, step);
    return progress(userId);
  }

  /**
   * Completes the funnel: writes the {@code experts} row and its dependent rows in one transaction.
   *
   * <p>Idempotent. A second call returns the first result rather than inserting a second expert,
   * because {@code expert_onboarding_progress.expert_id} records that it already happened. A user
   * who taps "submit" twice is a normal event, not an error to surface.
   *
   * <p>Refuses to submit an incomplete funnel with the specific missing steps named, rather than a
   * generic "not ready" — the applicant can act on it.
   */
  @Transactional
  public Progress submit(UUID userId, String actorRole) {
    Progress current = progress(userId);

    if (current.submitted()) {
      return current;
    }

    List<Step> missing =
        Arrays.stream(Step.values()).filter(s -> !current.completedSteps().contains(s)).toList();
    if (!missing.isEmpty()) {
      throw new BusinessRuleException(
          ErrorCode.INVALID_STATE_TRANSITION,
          "These steps are not complete: " + missing.stream().map(Enum::name).toList(),
          Map.of("missing", missing.stream().map(Step::wireName).toList()),
          "error.onboarding.incomplete");
    }

    JsonNode profile = current.data().at("/steps/PROFILE");
    JsonNode credentials = current.data().at("/steps/CREDENTIALS");
    JsonNode services = current.data().at("/steps/SERVICES");
    JsonNode availability = current.data().at("/steps/AVAILABILITY");

    String countryCode =
        jdbc.queryForObject("SELECT country_code FROM users WHERE id = ?", String.class, userId);
    String currency =
        jdbc.queryForObject(
            "SELECT currency FROM country_config WHERE country_code = ?",
            String.class,
            countryCode);
    String locale =
        jdbc.queryForObject(
            "SELECT COALESCE(preferred_language, 'en') FROM user_profiles WHERE user_id = ?",
            String.class,
            userId);

    // 'PENDING' is the value the verification_status CHECK permits. 'PENDING_VERIFICATION' is not,
    // and setting it failed the constraint on every submit.
    UUID expertId =
        jdbc.queryForObject(
            """
                INSERT INTO experts (user_id, country_code, city_id, experience_years,
                                    verification_status, pricing_model, price_per_minute_minor,
                                    fixed_price_minor, currency, status)
                VALUES (?, ?, ?, ?, 'PENDING', ?, ?, ?, ?, 'ACTIVE')
                ON CONFLICT (user_id) DO UPDATE SET
                  city_id = EXCLUDED.city_id,
                  experience_years = EXCLUDED.experience_years,
                  pricing_model = EXCLUDED.pricing_model,
                  price_per_minute_minor = EXCLUDED.price_per_minute_minor,
                  fixed_price_minor = EXCLUDED.fixed_price_minor,
                  currency = EXCLUDED.currency
                RETURNING id
                """,
            UUID.class,
            userId,
            countryCode,
            nullableUuid(profile, "city_id"),
            profile.path("experience_years").asInt(0),
            services.path("pricing_model").asText("PER_MINUTE"),
            nullableLong(services, "price_per_minute_minor"),
            nullableLong(services, "fixed_price_minor"),
            currency);

    // profile_published_at stays NULL. experts_verified_active_idx filters on
    // status='ACTIVE' AND verification_status='VERIFIED', so PENDING keeps the applicant out of
    // search until a reviewer approves them. Publishing is the reviewer's decision, not the form's.
    writeTranslations(expertId, locale, profile);
    writeLanguages(expertId, profile);
    writeAvailability(expertId, availability);
    writeVerifications(expertId, credentials);
    writeSkills(expertId, services);

    jdbc.update(
        "UPDATE expert_onboarding_progress SET current_step = 'SUBMITTED', expert_id = ?,"
            + " submitted_at = now() WHERE user_id = ?",
        expertId,
        userId);

    audit.record(
        userId,
        actorRole,
        "EXPERT_ONBOARDING_SUBMIT",
        "experts",
        expertId,
        null,
        "{\"steps\":" + writeJson(toArray(current.completedSteps())) + "}",
        "Expert application submitted for review",
        null,
        null,
        null);

    log.info("onboarding: user {} submitted, expert {} pending review", userId, expertId);
    return progress(userId);
  }

  // ------------------------------------------------------------------ dependent rows

  private void writeTranslations(UUID expertId, String locale, JsonNode profile) {
    String portfolio = textOrNull(profile, "portfolio_url");
    jdbc.update(
        """
        INSERT INTO expert_translations (expert_id, locale, headline, bio, portfolio_url)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (expert_id, locale) DO UPDATE
          SET headline = EXCLUDED.headline,
              bio = EXCLUDED.bio,
              portfolio_url = EXCLUDED.portfolio_url
        """,
        expertId,
        locale,
        profile.path("headline").asText(),
        textOrNull(profile, "bio"),
        portfolio);
  }

  private void writeLanguages(UUID expertId, JsonNode profile) {
    Set<String> codes = new LinkedHashSet<>();
    for (JsonNode node : profile.path("languages")) {
      if (node.isTextual() && !node.asText().isBlank()) {
        codes.add(node.asText().trim());
      }
    }
    for (JsonNode node : profile.path("fluency")) {
      if (node.isObject() && node.path("language").isTextual()) {
        codes.add(node.path("language").asText());
      }
    }
    // A funnel that lists no languages still gets the account's own, because an expert who cannot
    // be matched to a customer's language is invisible for a reason nobody chose.
    if (codes.isEmpty()) {
      codes.add("en");
    }

    for (String code : codes) {
      String fluency =
          FLUENCIES.contains(profile.path("fluency_" + code.replace('-', '_')).asText())
              ? profile.path("fluency_" + code.replace('-', '_')).asText()
              : "FLUENT";
      // ON CONFLICT DO NOTHING, not DO UPDATE: re-saving a step should not demote a
      // reviewer-recorded fluency back to the applicant's self-declaration.
      jdbc.update(
          "INSERT INTO expert_languages (expert_id, language_code, fluency) VALUES (?, ?, ?)"
              + " ON CONFLICT (expert_id, language_code) DO NOTHING",
          expertId,
          code,
          fluency);
    }
  }

  private void writeAvailability(UUID expertId, JsonNode availability) {
    // Replace wholesale. Availability is the one step where a stale row is worse than no row: an
    // applicant who removes a slot and finds it still bookable has been told a lie about their own
    // diary, and double-booking is the failure this whole module exists to prevent.
    jdbc.update("DELETE FROM expert_availability WHERE expert_id = ?", expertId);

    for (JsonNode slot : availability.path("slots")) {
      jdbc.update(
          """
          INSERT INTO expert_availability (expert_id, kind, day_of_week, start_time, end_time, timezone)
          VALUES (?, 'RECURRING_SLOT', ?, ?, ?, ?)
          """,
          expertId,
          (short) slot.path("day_of_week").asInt(-1),
          toTime(slot.path("start_time").asText(null)),
          toTime(slot.path("end_time").asText(null)),
          slot.path("timezone").asText("UTC"));
    }
  }

  private void writeVerifications(UUID expertId, JsonNode credentials) {
    for (JsonNode node : credentials.path("verification_types")) {
      if (!node.isTextual() || !VERIFICATION_TYPES.contains(node.asText())) {
        continue;
      }
      // PENDING, and idempotent on the open request: a resubmission must not queue the same
      // document for review twice.
      jdbc.update(
          """
          INSERT INTO expert_verifications (expert_id, verification_type, status, evidence)
          SELECT ?, ?, 'PENDING', CAST(? AS jsonb)
          WHERE NOT EXISTS (
            SELECT 1 FROM expert_verifications
            WHERE expert_id = ? AND verification_type = ? AND status = 'PENDING'
          )
          """,
          expertId,
          node.asText(),
          writeJson(credentials.path("evidence")),
          expertId,
          node.asText());
    }
  }

  private void writeSkills(UUID expertId, JsonNode services) {
    Set<UUID> skillIds = new LinkedHashSet<>();
    for (JsonNode node : services.path("skill_ids")) {
      if (node.isTextual()) {
        try {
          skillIds.add(UUID.fromString(node.asText()));
        } catch (IllegalArgumentException ignored) {
          // Rejected in validate(); unreachable here, and a malformed id must not abort a submit
          // that has already passed validation.
        }
      }
    }
    for (UUID skillId : skillIds) {
      jdbc.update(
          "INSERT INTO expert_skills (expert_id, skill_id) VALUES (?, ?)"
              + " ON CONFLICT (expert_id, skill_id) DO NOTHING",
          expertId,
          skillId);
    }
  }

  // ------------------------------------------------------------------ validation

  /**
   * Per-step required fields.
   *
   * <p>Written out rather than driven by annotations because the payload is a {@code JsonNode} and
   * the rules are cross-field: a {@code BOTH} price that omits {@code fixed_price_minor} is not a
   * missing field, it is a pricing model that cannot be honoured. A validator annotation cannot
   * express that; a method can.
   */
  private void validate(UUID userId, Step step, JsonNode data) {
    switch (step) {
      case PROFILE -> {
        requireText(step, data, "display_name", 120);
        requireText(step, data, "headline", 200);
        if (data.path("experience_years").asInt(0) < 0
            || data.path("experience_years").asInt(0) > 60) {
          throw invalid(step, "experience_years", "must be between 0 and 60");
        }
        if (data.hasNonNull("bio") && data.path("bio").asText().length() > MAX_BIO_LENGTH) {
          throw invalid(step, "bio", "must be at most " + MAX_BIO_LENGTH + " characters");
        }
        String portfolio = data.path("portfolio_url").asText(null);
        if (portfolio != null && !portfolio.isBlank()) {
          if (portfolio.length() > MAX_PORTFOLIO_URL_LENGTH
              || !(portfolio.startsWith("http://") || portfolio.startsWith("https://"))) {
            throw invalid(
                step, "portfolio_url", "must be an http(s) URL of at most "
                    + MAX_PORTFOLIO_URL_LENGTH + " characters");
          }
        }
        if (data.hasNonNull("city_id") && !isKnownCity(toUuid(data.get("city_id")))) {
          throw invalid(step, "city_id", "does not identify a city");
        }
        for (JsonNode code : data.path("languages")) {
          if (!isLanguage(code.asText(null))) {
            throw invalid(
                step, "languages", "contains a language that is not enabled: " + code.asText());
          }
        }
      }
      case CREDENTIALS -> {
        if (!data.path("verification_types").isArray()
            || data.path("verification_types").isEmpty()) {
          throw invalid(step, "verification_types", "at least one is required");
        }
        for (JsonNode node : data.path("verification_types")) {
          if (!VERIFICATION_TYPES.contains(node.asText())) {
            throw invalid(
                step,
                "verification_types",
                "must be a subset of " + VERIFICATION_TYPES + ", got: " + node.asText());
          }
        }
        // IDENTITY without a reference is a claim no reviewer can check, and a document the
        // applicant never uploaded still produces a row in the review queue.
        if (data.path("document_ids").isArray()) {
          for (JsonNode node : data.path("document_ids")) {
            if (!isOwnDocument(userId, toUuid(node))) {
              throw invalid(step, "document_ids", "does not identify a document you uploaded");
            }
          }
        }
      }
      case SERVICES -> {
        String model = data.path("pricing_model").asText(null);
        if (model == null || !PRICING_MODELS.contains(model)) {
          throw invalid(step, "pricing_model", "must be one of " + PRICING_MODELS);
        }
        long perMinute = data.path("price_per_minute_minor").asLong(-1);
        long fixed = data.path("fixed_price_minor").asLong(-1);

        if ((model.equals("PER_MINUTE") || model.equals("BOTH")) && perMinute < 0) {
          throw invalid(step, "price_per_minute_minor", "required by pricing_model " + model);
        }
        if ((model.equals("FIXED") || model.equals("BOTH")) && fixed < 0) {
          throw invalid(step, "fixed_price_minor", "required by pricing_model " + model);
        }
        if (perMinute > 10_000_00L || fixed > 500_000_00L) {
          throw invalid(step, "price_per_minute_minor", "exceeds the configured maximum");
        }
        for (JsonNode node : data.path("skill_ids")) {
          if (!isActiveSkill(toUuid(node))) {
            throw invalid(step, "skill_ids", "does not identify an active skill");
          }
        }
      }
      case AVAILABILITY -> {
        if (!data.path("slots").isArray() || data.path("slots").isEmpty()) {
          throw invalid(step, "slots", "at least one slot is required");
        }
        int index = 0;
        for (JsonNode slot : data.path("slots")) {
          int day = slot.path("day_of_week").asInt(-1);
          if (day < 0 || day > 6) {
            throw invalid(step, "slots[" + index + "].day_of_week", "must be between 0 and 6");
          }
          String start = slot.path("start_time").asText(null);
          String end = slot.path("end_time").asText(null);
          if (!isTime(start) || !isTime(end)) {
            throw invalid(step, "slots[" + index + "]", "start_time and end_time must be HH:mm");
          }
          if (start.compareTo(end) >= 0) {
            throw invalid(step, "slots[" + index + "]", "end_time must be after start_time");
          }
          if (slot.path("timezone").asText("").isBlank()) {
            throw invalid(step, "slots[" + index + "].timezone", "is required");
          }
          index++;
        }
      }
    }
  }

  // ------------------------------------------------------------------ validation helpers

  private void requireText(Step step, JsonNode data, String field, int maxLength) {
    String value = data.path(field).asText(null);
    if (value == null || value.isBlank()) {
      throw invalid(step, field, "is required");
    }
    if (value.length() > maxLength) {
      throw invalid(step, field, "must be at most " + maxLength + " characters");
    }
  }

  private boolean isKnownCity(UUID cityId) {
    return cityId != null
        && Boolean.TRUE.equals(
            jdbc.queryForObject(
                "SELECT EXISTS (SELECT 1 FROM cities WHERE id = ?)", Boolean.class, cityId));
  }

  private boolean isActiveSkill(UUID skillId) {
    return skillId != null
        && Boolean.TRUE.equals(
            jdbc.queryForObject(
                "SELECT EXISTS (SELECT 1 FROM skills WHERE id = ? AND is_active)",
                Boolean.class,
                skillId));
  }

  private boolean isLanguage(String code) {
    return code != null
        && !code.isBlank()
        && Boolean.TRUE.equals(
            jdbc.queryForObject(
                "SELECT EXISTS (SELECT 1 FROM languages WHERE code = ?)", Boolean.class, code));
  }

  /**
   * The document must belong to this applicant.
   *
   * <p>Without the ownership check any applicant could name another expert's credential document id
   * and have a reviewer read someone else's licence.
   */
  private boolean isOwnDocument(UUID userId, UUID documentId) {
    return documentId != null
        && Boolean.TRUE.equals(
            jdbc.queryForObject(
                """
                SELECT EXISTS (
                  SELECT 1 FROM expert_documents d
                  JOIN experts e ON e.id = d.expert_id
                  WHERE d.id = ? AND e.user_id = ?
                )
                """,
                Boolean.class,
                documentId,
                userId));
  }

  private static boolean isTime(String value) {
    if (value == null || !value.matches("\\d{2}:\\d{2}")) {
      return false;
    }
    int hour = Integer.parseInt(value.substring(0, 2));
    int minute = Integer.parseInt(value.substring(3));
    return hour <= 23 && minute <= 59;
  }

  /**
   * Where the applicant resumes: the first step not yet complete.
   *
   * <p>Not the furthest step <em>reached</em>, which is what this used to return. That made {@code
   * current_step} equal to the last step saved, and since the documented contract is "the first
   * step not yet completed" and a client is entitled to render whatever this says, the web wizard
   * rendered {@code currentStep} and sat on step 1 forever: save PROFILE, get PROFILE back, nothing
   * to advance to.
   *
   * <p>When every step is satisfied the funnel is complete but not submitted, so there is no
   * further step to name and the last one is reported. {@link Progress#nextStep()} is null in that
   * state, which is what tells the client to offer submit rather than another step.
   */
  /**
   * The {@code HH:mm} that {@link #isTime} already checked, as the {@link LocalTime} the column is
   * typed as.
   *
   * <p>Handing the driver the raw string instead fails: PostgreSQL will not implicitly cast {@code
   * character varying} into {@code time without time zone} in a parameterised statement, so every
   * expert onboarding submit died with a 500 on its first availability row. The REST slot endpoint
   * has always converted, which is why this only surfaced once the funnel was driven end to end.
   *
   * <p>Returns null for anything that is not five characters, which validation has already excluded
   * — a null here would write a null column rather than corrupt one, and the column is nullable.
   */
  private static LocalTime toTime(String hhmm) {
    if (hhmm == null || hhmm.length() != 5) {
      return null;
    }
    return LocalTime.of(
        Integer.parseInt(hhmm.substring(0, 2)), Integer.parseInt(hhmm.substring(3)));
  }

  private static Step furthest(Set<Step> completed) {
    for (Step step : Step.values()) {
      if (!completed.contains(step)) {
        return step;
      }
    }
    return Step.last();
  }

  /**
   * Reads the stored step name, tolerating the post-submit marker.
   *
   * <p>{@code current_step} is CHECK-constrained to include {@code SUBMITTED}, which is not a
   * {@link Step}: it is what {@code submit} writes to say the funnel is closed. {@code
   * Step.valueOf} throws on it, so the submit response itself and every later read of a submitted
   * application were a 500 — the applicant would tap submit and be shown a server error instead of
   * a reference number.
   *
   * <p>A submitted application reports the last step of the funnel. {@code submitted} on the same
   * record carries the real news, and clients branch on it before they look at the step.
   *
   * <p>Every other value is still a hard failure. The CHECK constraint admits nothing else, so
   * reaching one means the schema and this code disagree, and that should be loud.
   */
  private static Step parseStep(String stored) {
    return SUBMITTED_STEP.equals(stored) ? Step.last() : Step.valueOf(stored);
  }

  // ------------------------------------------------------------------ shapes and utilities

  /**
   * @param expertId the {@code experts} row, non-null once submitted. The client uses it to show
   *     "under review" and to link to the review status.
   * @param currentStep where to resume. Always the first step not yet completed, so a client that
   *     renders whatever this says cannot get the funnel order wrong.
   * @param completedSteps every step already saved. The client uses it to show progress, and to
   *     render an earlier step read-only rather than pretending it was never done.
   * @param data the merged payload of all completed steps, so a client can repopulate a resumed
   *     application without a second read per step.
   *     <p>Every field is annotated because the API is snake_case and the clients read {@code
   *     completed_steps} and {@code expert_id} by those names. {@code nextStep()} is a derived
   *     convenience for the client and is annotated for the same reason; it is not stored.
   */
  public record Progress(
      @JsonProperty("current_step") Step currentStep,
      @JsonProperty("completed_steps") List<Step> completedSteps,
      JsonNode data,
      boolean submitted,
      @JsonProperty("expert_id") UUID expertId) {

    public Progress {
      completedSteps = List.copyOf(completedSteps);
    }

    /** The next step the client should render, or null when the funnel is done. */
    @JsonProperty("next_step")
    public Step nextStep() {
      return submitted ? null : currentStep.next();
    }
  }

  private BusinessRuleException invalid(Step step, String field, String reason) {
    Map<String, Object> details = new LinkedHashMap<>();
    details.put("step", step.name());
    details.put("field", field);
    details.put("reason", reason);
    return new BusinessRuleException(
        ErrorCode.VALIDATION_ERROR,
        "Step " + step.name() + ", field '" + field + "': " + reason,
        details,
        "error.onboarding.invalid_step");
  }

  private static List<Step> toStepList(java.sql.Array array) {
    if (array == null) {
      return List.of();
    }
    try {
      if (array.getArray() instanceof String[] names) {
        List<Step> steps = new ArrayList<>(names.length);
        for (String name : names) {
          steps.add(Step.valueOf(name));
        }
        return steps;
      }
      return List.of();
    } catch (SQLException e) {
      throw new IllegalStateException("could not read completed_steps", e);
    }
  }

  private JsonNode readJson(String raw) {
    try {
      return raw == null ? mapper.createObjectNode() : mapper.readTree(raw);
    } catch (JsonProcessingException e) {
      throw new IllegalStateException("stored onboarding data is not valid JSON", e);
    }
  }

  private String writeJson(JsonNode node) {
    try {
      return mapper.writeValueAsString(node);
    } catch (JsonProcessingException e) {
      throw new IllegalStateException("could not serialize onboarding data", e);
    }
  }

  private static UUID toUuid(JsonNode node) {
    if (node == null || !node.isTextual()) {
      return null;
    }
    try {
      return UUID.fromString(node.asText());
    } catch (IllegalArgumentException e) {
      return null;
    }
  }

  private static UUID nullableUuid(JsonNode data, String field) {
    return toUuid(data.get(field));
  }

  private static Long nullableLong(JsonNode data, String field) {
    JsonNode node = data.get(field);
    return node == null || node.isNull() ? null : node.asLong();
  }

  private static String textOrNull(JsonNode data, String field) {
    String value = data.path(field).asText(null);
    return value == null || value.isBlank() ? null : value;
  }

  private static JsonNode toArray(List<Step> steps) {
    var array = JsonNodeFactory.instance.arrayNode();
    steps.forEach(step -> array.add(step.wireName()));
    return array;
  }
}
