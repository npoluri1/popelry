package com.popelry.platform.expert;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.popelry.platform.expert.service.TrustScoreService;
import com.popelry.platform.support.ApiTestSupport;
import java.time.LocalTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

/**
 * Stage 2's exit gate, end to end.
 *
 * <p>{@code DELIVERY_PLAN.md} states it as: <em>a verified expert publishes a complete profile with
 * skills, languages, prices and slots — and a category is added via admin with no code change.</em>
 * The catalogue half is in {@code CatalogApiTest}; this is the supply half, driven over HTTP.
 *
 * <p>The flow deliberately goes through every refusal rather than around it, because the refusals
 * are the feature. An expert who can publish an empty profile produces a search result that cannot
 * be booked, and the customer who taps it does not come back. Each assertion below corresponds to
 * one way that could happen.
 */
class ExpertSupplyTest extends ApiTestSupport {

  @Test
  @DisplayName("verified expert publishes a complete profile and becomes discoverable")
  void stage2ExitGate() {
    Registered expert = register("IN", "en");

    // 1. Becoming an expert does not require a second registration — the customer already exists.
    JsonNode applied = post("/v1/experts/apply", Map.of(), expert.accessToken(), HttpStatus.OK);
    UUID expertId = UUID.fromString(applied.at("/data/expert_id").asText());
    assertThat(applied.at("/data/verification_status").asText()).isEqualTo("UNVERIFIED");
    assertThat(applied.at("/data/published").asBoolean()).isFalse();
    // Nothing is published yet, so the checklist names everything still outstanding. A profile with
    // no name is not a profile, so `display_name` is part of the gate rather than something the
    // card invents a fallback for.
    assertThat(texts(applied.at("/data/missing_for_publication")))
        .contains("display_name", "headline", "skills", "languages", "pricing", "availability");

    // 2. Publishing before verification is refused as a 403, not a 400. It is not something the
    //    expert can fix by filling in a field, and the message must not send them to the wrong
    // screen.
    JsonNode unverified =
        post("/v1/experts/me/publish", Map.of(), expert.accessToken(), HttpStatus.FORBIDDEN);
    assertThat(unverified.at("/error/code").asText()).isEqualTo("EXPERT_NOT_VERIFIED");

    // 3. Submit identity evidence. A document alone grants nothing — it opens a case.
    JsonNode document =
        post(
            "/v1/experts/me/documents",
            Map.of(
                "doc_type", "GOVERNMENT_ID",
                "storage_key", "experts/" + expertId + "/id.pdf",
                "original_filename", "id.pdf",
                "mime_type", "application/pdf"),
            expert.accessToken(),
            HttpStatus.OK);
    UUID verificationId = UUID.fromString(document.at("/data/verification_id").asText());
    assertThat(document.at("/data/verification_type").asText()).isEqualTo("IDENTITY");

    // A public URL instead of a storage key is refused while it is still a 400 — the bucket is
    // private, and a document URL in the database is a permanent public link to someone's passport.
    JsonNode publicUrl =
        post(
            "/v1/experts/me/documents",
            Map.of("doc_type", "GOVERNMENT_ID", "storage_key", "https://example.com/id.pdf"),
            expert.accessToken(),
            HttpStatus.BAD_REQUEST);
    assertThat(publicUrl.at("/error/code").asText()).isEqualTo("VALIDATION_ERROR");

    // 4. A reviewer in another country must not be able to decide this case: the evidence is a
    //    passport, so scope is a data-protection boundary and not only an org chart.
    //
    //    Reviewers are real accounts, minted with their own user id as the token subject. That is
    //    not test scaffolding: `claimed_by` and `verified_by` are foreign keys to `users`, because
    //    an audit trail that points at an arbitrary identifier answers nothing when it is read.
    Registered singaporeReviewerAccount = register("SG", "en");
    String singaporeReviewer =
        devToken(List.of("COUNTRY_ADMIN"), "SG", singaporeReviewerAccount.userId());
    JsonNode outOfScope =
        get("/v1/admin/experts/pending-verification", singaporeReviewer, HttpStatus.OK);
    assertThat(outOfScope.at("/data").size()).isZero();

    // The Singapore reviewer can see the case exists and is out of scope — a 403, not a 404, so the
    // response does not send them to raise a bug about a missing case.
    JsonNode crossCountryClaim =
        post(
            "/v1/admin/experts/verifications/" + verificationId + "/claim",
            Map.of(),
            singaporeReviewer,
            HttpStatus.FORBIDDEN);
    assertThat(crossCountryClaim.at("/error/code").asText()).isEqualTo("RESOURCE_NOT_IN_SCOPE");

    Registered indianReviewerAccount = register("IN", "en");
    String reviewer = devToken(List.of("COUNTRY_ADMIN"), "IN", indianReviewerAccount.userId());
    JsonNode queue = get("/v1/admin/experts/pending-verification", reviewer, HttpStatus.OK);
    JsonNode caseRow = firstWhere(queue.at("/data"), "verification_id", verificationId.toString());
    assertThat(caseRow).as("the case is in the Indian reviewer's queue").isNotNull();

    // Claiming is atomic, and idempotent for the reviewer who already holds it.
    post(
        "/v1/admin/experts/verifications/" + verificationId + "/claim",
        Map.of(),
        reviewer,
        HttpStatus.OK);
    post(
        "/v1/admin/experts/verifications/" + verificationId + "/claim",
        Map.of(),
        reviewer,
        HttpStatus.OK);

    // 5. A rejection without a reason is refused: the expert is shown the reason, and "no" is not
    // one.
    JsonNode reasonless =
        post(
            "/v1/admin/experts/" + expertId + "/verifications/" + verificationId + "/decision",
            Map.of("approve", false),
            reviewer,
            HttpStatus.BAD_REQUEST);
    assertThat(reasonless.at("/error/code").asText()).isEqualTo("VALIDATION_ERROR");

    JsonNode decision =
        post(
            "/v1/admin/experts/" + expertId + "/verifications/" + verificationId + "/decision",
            Map.of("approve", true, "notes", "Passport matches the name on the account"),
            reviewer,
            HttpStatus.OK);
    assertThat(decision.at("/data/status").asText()).isEqualTo("APPROVED");
    assertThat(decision.at("/data/expert_verification_status").asText()).isEqualTo("VERIFIED");

    // 6. Verified but still incomplete: publishing is refused, and the response names every gap at
    //    once rather than one field per attempt.
    JsonNode incomplete =
        post("/v1/experts/me/publish", Map.of(), expert.accessToken(), HttpStatus.BAD_REQUEST);
    assertThat(texts(incomplete.at("/error/details/missing")))
        .containsExactlyInAnyOrder(
            "display_name", "headline", "skills", "languages", "pricing", "availability");

    // 7. Fill the profile in. Name on the account, headline in English; skills and languages from
    //    the catalogue.
    patch(
        "/v1/profile",
        Map.of("display_name", "Aarav Menon", "preferred_language", "en"),
        expert.accessToken(),
        HttpStatus.OK);
    put(
        "/v1/experts/me/headline",
        Map.of(
            "locale", "en",
            "headline", "AI systems architect, 12 years",
            "bio", "I build retrieval and evaluation pipelines."),
        expert.accessToken(),
        HttpStatus.OK);
    put(
        "/v1/experts/me/headline",
        Map.of("locale", "te", "headline", "ఏఐ సిస్టమ్స్ ఆర్కిటెక్ట్"),
        expert.accessToken(),
        HttpStatus.OK);

    JsonNode skills = get("/v1/catalog/skills?locale=en", null, HttpStatus.OK);
    UUID pythonSkill =
        UUID.fromString(firstWhere(skills.at("/data"), "key", "python").path("id").asText());
    UUID llmSkill =
        UUID.fromString(firstWhere(skills.at("/data"), "key", "llm_agents").path("id").asText());
    put(
        "/v1/experts/me/skills",
        Map.of(
            "skills",
            List.of(
                Map.of("skill_id", pythonSkill.toString(), "proficiency_level", 5),
                Map.of("skill_id", llmSkill.toString(), "proficiency_level", 4))),
        expert.accessToken(),
        HttpStatus.OK);

    // A language the market does not offer is refused, so a profile cannot claim a rarity nobody
    // can filter for.
    JsonNode badLanguage =
        put(
            "/v1/experts/me/languages",
            Map.of("languages", List.of(Map.of("language_code", "sv", "fluency", "FLUENT"))),
            expert.accessToken(),
            HttpStatus.BAD_REQUEST);
    assertThat(badLanguage.at("/error/code").asText()).isEqualTo("VALIDATION_ERROR");

    put(
        "/v1/experts/me/languages",
        Map.of(
            "languages",
            List.of(
                Map.of("language_code", "en", "fluency", "FLUENT"),
                Map.of("language_code", "te", "fluency", "NATIVE"))),
        expert.accessToken(),
        HttpStatus.OK);

    // Pricing: a zero rate is an empty form field, not a decision, and it produces bookings that
    // earn nothing.
    JsonNode zeroPrice =
        patch(
            "/v1/experts/me",
            Map.of("pricing_model", "PER_MINUTE", "price_per_minute_minor", 0),
            expert.accessToken(),
            HttpStatus.BAD_REQUEST);
    assertThat(zeroPrice.at("/error/code").asText()).isEqualTo("VALIDATION_ERROR");

    patch(
        "/v1/experts/me",
        Map.of(
            "pricing_model", "BOTH",
            "price_per_minute_minor", 2500,
            "fixed_price_minor", 40000,
            "experience_years", 12),
        expert.accessToken(),
        HttpStatus.OK);

    // A slot that ends before it starts is a booking engine waiting to place a negative duration.
    JsonNode backwardsSlot =
        post(
            "/v1/experts/me/slots",
            Map.of(
                "kind", "RECURRING_SLOT",
                "day_of_week", 2,
                "start_time", "18:00",
                "end_time", "09:00",
                "timezone", "Asia/Kolkata"),
            expert.accessToken(),
            HttpStatus.BAD_REQUEST);
    assertThat(backwardsSlot.at("/error/code").asText()).isEqualTo("VALIDATION_ERROR");

    JsonNode slot =
        post(
            "/v1/experts/me/slots",
            Map.of(
                "kind", "RECURRING_SLOT",
                "day_of_week", 2,
                "start_time", "09:00",
                "end_time", "13:00",
                "timezone", "Asia/Kolkata"),
            expert.accessToken(),
            HttpStatus.OK);
    assertThat(slot.at("/data/id").asText()).isNotBlank();

    // 8. The checklist is empty and publication succeeds.
    JsonNode ready = get("/v1/experts/me", expert.accessToken(), HttpStatus.OK);
    assertThat(texts(ready.at("/data/missing_for_publication"))).isEmpty();
    assertThat(ready.at("/data/trust_score/score").asDouble()).isGreaterThan(0.0);

    JsonNode published =
        post("/v1/experts/me/publish", Map.of(), expert.accessToken(), HttpStatus.OK);
    assertThat(published.at("/data/published").asBoolean()).isTrue();

    // 9. Discoverable: an anonymous caller searching the market finds the expert, with their
    //    price, their skills and their languages. Paged rather than one page of 50: the demo and
    //    dummy supply together now outnumber the API's maximum page size, so a single fetch would
    //    assert where the fresh expert ranks among them — which is not what this step is about.
    //    Discoverability means the expert is reachable through the search contract, at any offset.
    JsonNode card =
        findInSearch(
            "/v1/experts?country_code=IN&category=AI_TECHNOLOGY&limit=50", expertId.toString());
    assertThat(card).as("a published, verified expert is discoverable").isNotNull();
    assertThat(card.path("name").asText()).isEqualTo("Aarav Menon");
    assertThat(card.path("currency").asText()).isEqualTo("INR");
    assertThat(card.path("price_per_minute_minor").asLong()).isEqualTo(2500);
    assertThat(card.path("skills").size()).isEqualTo(2);
    assertThat(texts(card.path("languages"))).contains("en", "te");
    assertThat(card.path("available_now").asBoolean()).isFalse();

    // 9b. The cost estimator (E1) resolves the same rate this expert will be charged at, before
    //     any booking exists. Anonymous, because the profile it belongs to is anonymous.
    JsonNode estimate =
        get("/v1/pricing/estimate?expert_id=" + expertId + "&minutes=10", null, HttpStatus.OK);
    assertThat(estimate.at("/data/unit_price_minor").asLong()).isEqualTo(2500L);
    assertThat(estimate.at("/data/total_minor").asLong()).isEqualTo(25_000L);
    assertThat(estimate.at("/data/currency").asText()).isEqualTo("INR");
    assertThat(estimate.at("/data/pricing_model").asText()).isEqualTo("PER_MINUTE");
    assertThat(estimate.at("/data/source").asText()).isEqualTo("expert_pricing");

    // 10. The public profile localises, and an unlisted expert is a 404 rather than an empty shell.
    JsonNode publicProfile = get("/v1/experts/" + expertId + "?locale=te", null, HttpStatus.OK);
    assertThat(publicProfile.at("/data/headline/headline").asText())
        .isEqualTo("ఏఐ సిస్టమ్స్ ఆర్కిటెక్ట్");
    // The breakdown comes back as structured components, not as a JSON string every client would
    // have to parse for itself.
    JsonNode trust = publicProfile.at("/data/trust_score");
    assertThat(trust.path("components").size()).isEqualTo(6);
    assertThat(trust.path("score_version").asInt()).isEqualTo(TrustScoreService.SCORE_VERSION);
    assertThat(trust.path("components").findValuesAsText("name"))
        .containsExactlyInAnyOrder(
            "verification",
            "rating",
            "response_rate",
            "completed",
            "repeat_customers",
            "reliability");

    Registered stranger = register("IN", "en");
    post("/v1/experts/apply", Map.of(), stranger.accessToken(), HttpStatus.OK);
    UUID strangerExpertId =
        UUID.fromString(
            get("/v1/experts/me", stranger.accessToken(), HttpStatus.OK)
                .at("/data/expert_id")
                .asText());
    get("/v1/experts/" + strangerExpertId, null, HttpStatus.NOT_FOUND);

    // 11. "Available now" is a bounded claim, and it moves the expert to the top of a live search.
    JsonNode presence =
        post(
            "/v1/experts/me/available-now",
            Map.of("minutes", 30),
            expert.accessToken(),
            HttpStatus.OK);
    assertThat(presence.at("/data/available_until").asText()).isNotBlank();

    JsonNode liveCard =
        findInSearch(
            "/v1/experts?country_code=IN&available_now=true&limit=50", expertId.toString());
    assertThat(liveCard).as("an available expert appears in a live search").isNotNull();
    assertThat(liveCard.path("available_now").asBoolean()).isTrue();

    // 12. And it can be withdrawn immediately, because the customer on their way deserves that.
    delete("/v1/experts/me/available-now", expert.accessToken(), HttpStatus.OK);
    JsonNode offline = get("/v1/experts?country_code=IN&available_now=true", null, HttpStatus.OK);
    assertThat(firstWhere(offline.at("/data/experts"), "expert_id", expertId.toString())).isNull();

    // 13. Unpublishing removes them from search without destroying the profile, so bookings already
    //     made against their slots remain explicable.
    post("/v1/experts/me/unpublish", Map.of(), expert.accessToken(), HttpStatus.OK);
    JsonNode afterUnpublish = get("/v1/experts?country_code=IN", null, HttpStatus.OK);
    assertThat(firstWhere(afterUnpublish.at("/data/experts"), "expert_id", expertId.toString()))
        .isNull();
    get("/v1/experts/" + expertId, null, HttpStatus.NOT_FOUND);
    assertThat(get("/v1/experts/me", expert.accessToken(), HttpStatus.OK).at("/data/skills").size())
        .as("the profile itself is intact")
        .isEqualTo(2);
  }

  @Test
  @DisplayName("an expert's own record is never writable by another expert")
  void expertRecordsAreNotCrossWritable() {
    Registered first = register("IN", "en");
    post("/v1/experts/apply", Map.of(), first.accessToken(), HttpStatus.OK);

    Registered second = register("IN", "en");
    post("/v1/experts/apply", Map.of(), second.accessToken(), HttpStatus.OK);

    // The second expert's writes land on their own record. There is no expert id in any /me path,
    // which removes the whole class of "changed the id in the URL" bugs rather than guarding it.
    put(
        "/v1/experts/me/headline",
        Map.of("locale", "en", "headline", "Second expert"),
        second.accessToken(),
        HttpStatus.OK);

    assertThat(
            get("/v1/experts/me", first.accessToken(), HttpStatus.OK)
                .at("/data/headline/headline")
                .asText())
        .isEmpty();
    assertThat(
            get("/v1/experts/me", second.accessToken(), HttpStatus.OK)
                .at("/data/headline/headline")
                .asText())
        .isEqualTo("Second expert");

    // A customer who has not applied has no expert record and cannot pretend to have one: the row
    // is
    // created for them on first access, which is how onboarding resumes after a dropped connection.
    Registered customer = register("IN", "en");
    JsonNode applied = post("/v1/experts/apply", Map.of(), customer.accessToken(), HttpStatus.OK);
    assertThat(applied.at("/data/expert_id").asText()).isNotBlank();
    // Applying twice is the same as applying once.
    assertThat(
            post("/v1/experts/apply", Map.of(), customer.accessToken(), HttpStatus.OK)
                .at("/data/expert_id")
                .asText())
        .isEqualTo(applied.at("/data/expert_id").asText());
  }

  @Test
  @DisplayName("a booking slot cannot be duplicated, so one hour is never sold twice")
  void duplicateSlotsAreRejected() {
    Registered expert = register("IN", "en");
    post("/v1/experts/apply", Map.of(), expert.accessToken(), HttpStatus.OK);

    Map<String, Object> slot =
        Map.of(
            "kind",
            "RECURRING_SLOT",
            "day_of_week",
            4,
            "start_time",
            LocalTime.of(10, 0).toString(),
            "end_time",
            LocalTime.of(11, 0).toString(),
            "timezone",
            "Asia/Kolkata");

    post("/v1/experts/me/slots", slot, expert.accessToken(), HttpStatus.OK);
    // The unique index is the guard: two bookings for the same hour is discovered at the customer's
    // expense, so it is enforced where the application cannot forget it.
    post("/v1/experts/me/slots", slot, expert.accessToken(), HttpStatus.CONFLICT);
  }

  // ------------------------------------------------------------------ helpers

  /**
   * Pages the public search until the expert turns up, or a short page proves the pool is
   * exhausted. Returns {@code null} when the expert is not reachable at any offset.
   *
   * <p>Bounds the walk past the point a full pool could justify so a server that always returns a
   * full page cannot spin this test forever.
   */
  private JsonNode findInSearch(String path, String expertIdValue) {
    final int pageSize = 50;
    for (int offset = 0, pages = 0; pages < 40; offset += pageSize, pages++) {
      JsonNode page = get(path + "&offset=" + offset, null, HttpStatus.OK);
      JsonNode experts = page.at("/data/experts");
      JsonNode hit = firstWhere(experts, "expert_id", expertIdValue);
      if (hit != null || experts.size() < pageSize) {
        return hit;
      }
    }
    return null;
  }

  private static JsonNode firstWhere(JsonNode array, String field, String value) {
    if (array == null || !array.isArray()) {
      return null;
    }
    for (JsonNode node : array) {
      if (value.equals(node.path(field).asText())) {
        return node;
      }
    }
    return null;
  }

  private static List<String> texts(JsonNode array) {
    if (array == null || !array.isArray()) {
      return List.of();
    }
    return java.util.stream.StreamSupport.stream(array.spliterator(), false)
        .map(JsonNode::asText)
        .toList();
  }
}
