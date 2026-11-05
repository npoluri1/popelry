package com.popelry.platform.expert.onboarding;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.popelry.platform.support.ApiTestSupport;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * Stage 10's expert application over real HTTP.
 *
 * <p>The gates that matter here are all cross-step, which is why they are worth asserting over HTTP
 * rather than at the service level:
 *
 * <ul>
 *   <li>validation is per step, at save time, not at submit — a funnel that only complains after
 *       four steps is a funnel people abandon;
 *   <li>saving merges rather than replaces, so a client that walks the funnel one step at a time
 *       cannot erase the three steps it already did;
 *   <li>submit is gated on all four steps, names what is missing, and is idempotent;
 *   <li>the applicant is the token — there is no user id anywhere in the path, query or body;
 *   <li>submitted means pending review: finishing the form must not make the applicant findable.
 * </ul>
 */
class ExpertOnboardingFlowTest extends ApiTestSupport {

  private static final String PROGRESS = "/v1/onboarding/expert";

  @Autowired private JdbcTemplate jdbc;

  @Test
  @DisplayName(
      "onboarding validates per step, merges, gates submit on all four steps, then pends review")
  void onboardingFlow() {
    Registered applicant = register("IN", "en");

    // ---------------- a new applicant gets an empty funnel, not a 404 ----------------
    JsonNode fresh = get(PROGRESS, applicant.accessToken(), HttpStatus.OK);
    assertThat(fresh.at("/data/current_step").asText()).isEqualTo("PROFILE");
    assertThat(fresh.at("/data/next_step").asText()).isEqualTo("CREDENTIALS");
    assertThat(fresh.at("/data/submitted").asBoolean()).isFalse();
    assertThat(steps(fresh)).isEmpty();
    assertThat(absent(fresh.at("/data/expert_id"))).as("no expert exists before submit").isTrue();

    // ---------------- validation happens at save time, per step ----------------
    // A blank name is refused, and the field is named.
    assertThat(
            rejectStep(applicant, "PROFILE", Map.of("display_name", "  ", "headline", "x"))
                .at("/error/code")
                .asText())
        .isEqualTo("VALIDATION_ERROR");
    assertThat(
            rejectStep(applicant, "PROFILE", Map.of("display_name", "  ", "headline", "x"))
                .at("/error/details/field")
                .asText())
        .isEqualTo("display_name");

    // The step is still incomplete, so the write really was refused rather than half-applied.
    assertThat(steps(get(PROGRESS, applicant.accessToken(), HttpStatus.OK))).isEmpty();

    // Out-of-range experience.
    assertThat(
            rejectStep(
                    applicant,
                    "PROFILE",
                    Map.of("display_name", "Range Test", "headline", "x", "experience_years", 61))
                .at("/error/details/field")
                .asText())
        .isEqualTo("experience_years");

    // Bio is optional but capped: an unbounded free-text field is a page that never renders.
    assertThat(
            rejectStep(
                    applicant,
                    "PROFILE",
                    Map.of("display_name", "Bio Cap", "headline", "x", "bio", "x".repeat(501)))
                .at("/error/details/field")
                .asText())
        .isEqualTo("bio");

    // A portfolio link must be http(s): javascript: on a profile is an XSS delivery mechanism.
    assertThat(
            rejectStep(
                    applicant,
                    "PROFILE",
                    Map.of(
                        "display_name", "Scheme Test",
                        "headline", "x",
                        "portfolio_url", "javascript:alert(1)"))
                .at("/error/details/field")
                .asText())
        .isEqualTo("portfolio_url");

    // An unknown step never reaches the service: Jackson's enum binding refuses it.
    JsonNode unknownStep =
        post(
            PROGRESS + "/step",
            Map.of("step", "WHATEVER", "data", Map.of("display_name", "x")),
            applicant.accessToken(),
            HttpStatus.BAD_REQUEST);
    assertThat(unknownStep.at("/error/code").asText()).isEqualTo("VALIDATION_ERROR");

    // Credentials: none claimed, and a type outside the CHECK constraint.
    assertThat(rejectStep(applicant, "CREDENTIALS", Map.of()).at("/error/details/field").asText())
        .isEqualTo("verification_types");
    assertThat(
            rejectStep(applicant, "CREDENTIALS", Map.of("verification_types", List.of("PASSPORT")))
                .at("/error/details/field")
                .asText())
        .isEqualTo("verification_types");

    // Services: an unknown pricing model, and the cross-field rule that cannot be an annotation —
    // PER_MINUTE with no per-minute price.
    assertThat(
            rejectStep(applicant, "SERVICES", Map.of("pricing_model", "HOURLY"))
                .at("/error/details/field")
                .asText())
        .isEqualTo("pricing_model");
    assertThat(
            rejectStep(applicant, "SERVICES", Map.of("pricing_model", "PER_MINUTE"))
                .at("/error/details/field")
                .asText())
        .isEqualTo("price_per_minute_minor");

    // Availability: no slots, and a slot that ends before it starts.
    assertThat(
            rejectStep(applicant, "AVAILABILITY", Map.of("slots", List.of()))
                .at("/error/details/field")
                .asText())
        .isEqualTo("slots");
    assertThat(
            rejectStep(
                    applicant,
                    "AVAILABILITY",
                    Map.of(
                        "slots",
                        List.of(
                            Map.of(
                                "day_of_week",
                                4,
                                "start_time",
                                "13:00",
                                "end_time",
                                "09:00",
                                "timezone",
                                "Asia/Kolkata"))))
                .at("/error/details/field")
                .asText())
        .isEqualTo("slots[0]");

    // ---------------- submit is gated on all four steps, and names what is missing
    // ----------------
    JsonNode premature =
        post(PROGRESS + "/submit", null, applicant.accessToken(), HttpStatus.BAD_REQUEST);
    assertThat(premature.at("/error/code").asText()).isEqualTo("INVALID_STATE_TRANSITION");
    assertThat(premature.at("/error/details/missing").size())
        .as("an applicant can act on a named gap, not a generic 'not ready'")
        .isEqualTo(4);
    assertThat(premature.at("/error/message").asText()).contains("PROFILE");

    // Nothing was written: no expert row exists for an application that never submitted.
    assertThat(countExperts(applicant)).isZero();

    // ---------------- walk the funnel, one step at a time ----------------
    JsonNode afterProfile =
        saveStep(
            applicant,
            "PROFILE",
            Map.of(
                "display_name",
                "Funnel Test " + uniqueSuffix(),
                "headline",
                "Mechanical engineer",
                "bio",
                "Fifteen years on industrial pumps.",
                "portfolio_url",
                "https://portfolio.example/me",
                "experience_years",
                15,
                "languages",
                List.of("en")));
    assertThat(afterProfile.at("/data/current_step").asText()).isEqualTo("CREDENTIALS");
    assertThat(steps(afterProfile)).containsExactly("PROFILE");

    // Merge, not replace: the next save must leave PROFILE alone.
    JsonNode afterCredentials =
        saveStep(
            applicant,
            "CREDENTIALS",
            Map.of("verification_types", List.of("IDENTITY", "EXPERIENCE")));
    assertThat(steps(afterCredentials)).containsExactly("PROFILE", "CREDENTIALS");
    assertThat(afterCredentials.at("/data/data/steps/PROFILE/headline").asText())
        .as("a step-at-a-time client must not erase the steps already done")
        .isEqualTo("Mechanical engineer");

    JsonNode afterServices =
        saveStep(
            applicant,
            "SERVICES",
            Map.of(
                "pricing_model", "BOTH",
                "price_per_minute_minor", 2000,
                "fixed_price_minor", 50000));
    assertThat(steps(afterServices)).containsExactly("PROFILE", "CREDENTIALS", "SERVICES");

    JsonNode afterAvailability = saveStep(applicant, "AVAILABILITY", availability());
    assertThat(steps(afterAvailability))
        .containsExactly("PROFILE", "CREDENTIALS", "SERVICES", "AVAILABILITY");

    // ---------------- resume: the saved state survives a fresh read ----------------
    JsonNode resumed = get(PROGRESS, applicant.accessToken(), HttpStatus.OK);
    assertThat(steps(resumed))
        .containsExactly("PROFILE", "CREDENTIALS", "SERVICES", "AVAILABILITY");
    assertThat(resumed.at("/data/submitted").asBoolean()).isFalse();

    // ---------------- submit writes one expert, pending, unpublished ----------------
    JsonNode submitted = post(PROGRESS + "/submit", null, applicant.accessToken(), HttpStatus.OK);
    assertThat(submitted.at("/data/submitted").asBoolean()).isTrue();
    assertThat(submitted.at("/data/expert_id").asText()).isNotBlank();
    UUID expertId = UUID.fromString(submitted.at("/data/expert_id").asText());
    assertThat(countExperts(applicant)).as("ON CONFLICT (user_id), not two rows").isEqualTo(1);

    // Pending, not visible: finishing a form is not a way to make yourself findable.
    assertThat(verificationStatus(expertId)).isEqualTo("PENDING");
    assertThat(publishedAt(expertId))
        .as("publishing is the reviewer's decision, not the form's")
        .isNull();

    // The dependent rows the four steps produced.
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM expert_availability WHERE expert_id = ?",
                Integer.class,
                expertId))
        .isEqualTo(1);
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM expert_verifications WHERE expert_id = ?",
                Integer.class,
                expertId))
        .as("one claim row per verification type claimed")
        .isEqualTo(2);
    assertThat(
            jdbc.queryForObject(
                "SELECT headline FROM expert_translations WHERE expert_id = ? AND locale = ?",
                String.class,
                expertId,
                "en"))
        .isEqualTo("Mechanical engineer");
    assertThat(
            jdbc.queryForObject(
                "SELECT portfolio_url FROM expert_translations WHERE expert_id = ? AND locale = ?",
                String.class,
                expertId,
                "en"))
        .as("the PROFILE step's portfolio link persists through submit")
        .isEqualTo("https://portfolio.example/me");

    // BOTH carries both prices through, which is the rule that could not be an annotation.
    assertThat(
            jdbc.queryForObject(
                "SELECT pricing_model || '/' || price_per_minute_minor || '/' || fixed_price_minor"
                    + " FROM experts WHERE id = ?",
                String.class,
                expertId))
        .isEqualTo("BOTH/2000/50000");

    // ---------------- idempotent submit, and a submitted funnel is closed ----------------
    JsonNode again = post(PROGRESS + "/submit", null, applicant.accessToken(), HttpStatus.OK);
    assertThat(again.at("/data/expert_id").asText()).isEqualTo(expertId.toString());
    assertThat(countExperts(applicant))
        .as("a double-tap on submit is a normal event, not a second expert")
        .isEqualTo(1);

    JsonNode lateEdit =
        post(
            PROGRESS + "/step",
            Map.of(
                "step",
                "PROFILE",
                "data",
                Map.of("display_name", "Changed My Mind", "headline", "y")),
            applicant.accessToken(),
            HttpStatus.BAD_REQUEST);
    assertThat(lateEdit.at("/error/code").asText()).isEqualTo("INVALID_STATE_TRANSITION");

    // A submitted application still reads back: the applicant needs a reference after they submit.
    JsonNode afterSubmit = get(PROGRESS, applicant.accessToken(), HttpStatus.OK);
    assertThat(afterSubmit.at("/data/submitted").asBoolean()).isTrue();
    assertThat(afterSubmit.at("/data/expert_id").asText()).isEqualTo(expertId.toString());
    assertThat(absent(afterSubmit.at("/data/next_step")))
        .as("there is no step after the funnel ends")
        .isTrue();

    // ---------------- the applicant is the token ----------------
    Registered stranger = register("IN", "en");
    assertThat(steps(get(PROGRESS, stranger.accessToken(), HttpStatus.OK)))
        .as("another applicant's application is not visible")
        .isEmpty();
    post(PROGRESS + "/submit", null, stranger.accessToken(), HttpStatus.BAD_REQUEST);

    // Unauthenticated is a 401, not an empty funnel for "nobody".
    get(PROGRESS, null, HttpStatus.UNAUTHORIZED);
  }

  // ------------------------------------------------------------------ helpers

  /** A step the backend accepts. */
  private JsonNode saveStep(Registered applicant, String step, Map<String, Object> data) {
    return post(
        PROGRESS + "/step",
        Map.of("step", step, "data", data),
        applicant.accessToken(),
        HttpStatus.OK);
  }

  /** A step the backend refuses: 400 VALIDATION_ERROR, nothing written. */
  private JsonNode rejectStep(Registered applicant, String step, Map<String, Object> data) {
    return post(
        PROGRESS + "/step",
        Map.of("step", step, "data", data),
        applicant.accessToken(),
        HttpStatus.BAD_REQUEST);
  }

  private int countExperts(Registered applicant) {
    return jdbc.queryForObject(
        "SELECT count(*) FROM experts WHERE user_id = ?", Integer.class, applicant.userId());
  }

  private String verificationStatus(UUID expertId) {
    return jdbc.queryForObject(
        "SELECT verification_status FROM experts WHERE id = ?", String.class, expertId);
  }

  private java.time.OffsetDateTime publishedAt(UUID expertId) {
    return jdbc.queryForObject(
        "SELECT profile_published_at FROM experts WHERE id = ?",
        java.time.OffsetDateTime.class,
        expertId);
  }

  private static Map<String, Object> availability() {
    return Map.of(
        "slots",
        List.of(
            Map.of(
                "day_of_week", 4,
                "start_time", "09:00",
                "end_time", "13:00",
                "timezone", "Asia/Kolkata")));
  }

  private static List<String> steps(JsonNode progress) {
    List<String> out = new ArrayList<>();
    for (JsonNode node : progress.at("/data/completed_steps")) {
      out.add(node.asText());
    }
    return out;
  }

  /**
   * True when a path is absent or an explicit JSON null.
   *
   * <p>{@code at()} returns a {@code MissingNode} for a path that was omitted and a {@code
   * NullNode} for one that was serialised as null, and the two are the same fact to a client but
   * not the same method call. Whether Jackson omits or writes null depends on the record's include
   * policy, so a test that asserts one of them is asserting an accident of serialisation.
   */
  private static boolean absent(JsonNode node) {
    return node.isMissingNode() || node.isNull();
  }
}
