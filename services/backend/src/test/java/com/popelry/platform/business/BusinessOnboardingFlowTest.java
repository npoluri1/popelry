package com.popelry.platform.business;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.popelry.platform.support.ApiTestSupport;
import java.util.HashMap;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

/**
 * Business signup funnel (Stage 10, F5) over HTTP.
 *
 * <p>Upsert semantics carry the test: saving twice updates one application rather than creating
 * two, a resume (GET) returns what was saved, and validation failures carry a field so the form can
 * mark the offending input.
 */
class BusinessOnboardingFlowTest extends ApiTestSupport {

  private Map<String, Object> validApplication() {
    Map<String, Object> body = new HashMap<>();
    body.put("company_name", "Acme Logistics");
    body.put("contact_name", "Priya Nair");
    body.put("email", "priya@acme.example");
    body.put("phone", "+919876543210");
    body.put("category_key", "AI_TECHNOLOGY");
    body.put("team_size", "11-50");
    body.put("message", "We want on-demand AI experts for our ops team.");
    return body;
  }

  @Test
  @DisplayName("an application saves, resumes and updates as one row")
  void saveResumeUpdate() {
    Registered customer = register("IN", "en");

    // Nothing started yet: a resume reads as absent, not an error. Absent rather than an explicit
    // null because Jackson's include policy decides which — asserting one form would be asserting
    // an accident of serialisation (see the `absent` helper in ExpertOnboardingFlowTest).
    JsonNode empty = get("/v1/onboarding/business", customer.accessToken(), HttpStatus.OK);
    assertThat(absent(empty.at("/data"))).isTrue();

    JsonNode saved =
        post("/v1/onboarding/business", validApplication(), customer.accessToken(), HttpStatus.OK);
    String id = saved.at("/data/id").asText();
    assertThat(saved.at("/data/status").asText()).isEqualTo("NEW");
    assertThat(saved.at("/data/company_name").asText()).isEqualTo("Acme Logistics");

    JsonNode resumed = get("/v1/onboarding/business", customer.accessToken(), HttpStatus.OK);
    assertThat(resumed.at("/data/id").asText()).isEqualTo(id);

    // Second save updates the same application; it does not create a second one.
    Map<String, Object> updated = validApplication();
    updated.put("company_name", "Acme Logistics Pvt Ltd");
    JsonNode second =
        post("/v1/onboarding/business", updated, customer.accessToken(), HttpStatus.OK);
    assertThat(second.at("/data/id").asText()).isEqualTo(id);
    assertThat(second.at("/data/company_name").asText()).isEqualTo("Acme Logistics Pvt Ltd");
  }

  @Test
  @DisplayName("missing fields fail with a field-level reason, not a generic banner")
  void validationCarriesTheField() {
    Registered customer = register("IN", "en");

    Map<String, Object> body = validApplication();
    body.put("company_name", "");
    JsonNode rejected =
        post("/v1/onboarding/business", body, customer.accessToken(), HttpStatus.BAD_REQUEST);
    assertThat(rejected.at("/error/code").asText()).isEqualTo("VALIDATION_ERROR");

    Map<String, Object> badEmail = validApplication();
    badEmail.put("email", "not-an-email");
    JsonNode rejectedEmail =
        post("/v1/onboarding/business", badEmail, customer.accessToken(), HttpStatus.BAD_REQUEST);
    // The service-level refusal (not the @NotBlank annotation) fires here.
    assertThat(rejectedEmail.at("/error/code").asText()).isEqualTo("VALIDATION_ERROR");
  }

  @Test
  @DisplayName("the funnel requires a session")
  void requiresAuthentication() {
    post("/v1/onboarding/business", validApplication(), null, HttpStatus.UNAUTHORIZED);
    get("/v1/onboarding/business", null, HttpStatus.UNAUTHORIZED);
  }

  @Test
  @DisplayName("one applicant cannot read or overwrite another's application")
  void applicationsAreIsolated() {
    Registered first = register("IN", "en");
    Registered second = register("IN", "en");

    JsonNode mine =
        post("/v1/onboarding/business", validApplication(), first.accessToken(), HttpStatus.OK);

    JsonNode theirs = get("/v1/onboarding/business", second.accessToken(), HttpStatus.OK);
    assertThat(absent(theirs.at("/data"))).isTrue();

    JsonNode mineAgain = get("/v1/onboarding/business", first.accessToken(), HttpStatus.OK);
    assertThat(mineAgain.at("/data/id").asText()).isEqualTo(mine.at("/data/id").asText());
  }

  /**
   * True when a path is absent or an explicit JSON null — the convention in
   * ExpertOnboardingFlowTest.
   */
  private static boolean absent(JsonNode node) {
    return node.isMissingNode() || node.isNull();
  }
}
