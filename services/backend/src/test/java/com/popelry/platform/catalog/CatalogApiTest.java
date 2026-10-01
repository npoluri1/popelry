package com.popelry.platform.catalog;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.popelry.platform.support.ApiTestSupport;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

/**
 * Stage 2's catalogue, over real HTTP.
 *
 * <p>Two things are being proven here, and they are the two halves of the stage's purpose:
 *
 * <ol>
 *   <li>The catalogue is <b>readable without a session</b> and <b>localised at read time</b>, with
 *       a working fallback. If this regresses, browse breaks for anonymous visitors — the majority
 *       of traffic — and it breaks silently for every locale except the one the developer tested.
 *   <li>A category can be <b>added by an administrator with no deployment</b>. The exit gate is
 *       written as a claim about the system, so it is tested as one: create through the admin API,
 *       then read it back through the public API.
 * </ol>
 */
class CatalogApiTest extends ApiTestSupport {

  @Test
  @DisplayName("anonymous callers can browse, and names resolve per locale with English fallback")
  void publicCatalogIsLocalised() {
    // No bearer token anywhere in this test. Public browse is the point.
    JsonNode countries = get("/v1/catalog/countries", null, HttpStatus.OK);
    assertThat(countries.at("/success").asBoolean()).isTrue();

    JsonNode india = firstWhere(countries.at("/data"), "code", "IN");
    assertThat(india).as("India is a configured market").isNotNull();
    assertThat(india.path("currency").asText()).isEqualTo("INR");
    assertThat(india.path("payment_provider").asText()).isEqualTo("RAZORPAY");

    // Telugu is seeded for the AI category, so it must come back translated.
    JsonNode telugu = get("/v1/catalog/categories?locale=te", null, HttpStatus.OK);
    JsonNode aiTechTe = firstWhere(telugu.at("/data"), "key", "AI_TECHNOLOGY");
    assertThat(aiTechTe).as("the seeded category tree is present").isNotNull();
    assertThat(aiTechTe.path("name").asText()).isEqualTo("ఏఐ మరియు టెక్నాలజీ");

    // Kannada has no catalogue translations yet, so it must fall back to English rather than
    // rendering the raw key. A raw key in a browse list reads as a bug to a customer.
    JsonNode kannada = get("/v1/catalog/categories?locale=kn", null, HttpStatus.OK);
    JsonNode aiTechKn = firstWhere(kannada.at("/data"), "key", "AI_TECHNOLOGY");
    assertThat(aiTechKn.path("name").asText()).isNotBlank();
    assertThat(aiTechKn.path("name").asText()).doesNotContain("category.");

    // The tree has leaves. An empty subcategory list was a real defect: V4 seeded services by
    // joining a table nothing had populated, so the whole level silently did not exist.
    assertThat(aiTechKn.path("subcategories").size())
        .as("subcategories are seeded")
        .isGreaterThan(0);
    JsonNode aiConsulting = firstWhere(aiTechKn.path("subcategories"), "key", "AI_CONSULTING");
    assertThat(aiConsulting.path("services").size())
        .as("services hang off subcategories")
        .isGreaterThan(0);
    assertThat(aiConsulting.path("name").asText()).isNotBlank();

    JsonNode cities = get("/v1/catalog/cities?country=IN", null, HttpStatus.OK);
    assertThat(names(cities.at("/data"))).contains("Bengaluru");

    // Skill names come from the key store, not from the humaniser that turns `llm_agents` into
    // "Llm Agents". The difference between a translated name and a humanised key is only visible in
    // an assertion like this one.
    JsonNode skills = get("/v1/catalog/skills?locale=en", null, HttpStatus.OK);
    assertThat(skills.at("/data").size()).as("skills are seeded").isGreaterThan(0);
    JsonNode python = firstWhere(skills.at("/data"), "key", "python");
    assertThat(python.path("name").asText()).isEqualTo("Python");
    assertThat(firstWhere(skills.at("/data"), "key", "llm_agents").path("name").asText())
        .isEqualTo("LLM & AI agents");
    // Home-services skills exist now, which is what makes supply in that category matchable.
    assertThat(firstWhere(skills.at("/data"), "key", "electrical")).isNotNull();

    // An unsupported market is refused with a code the client can act on, not an empty list. The
    // status is 400 rather than 404 because the answer is "we do not operate there", which is a
    // statement about the request rather than about a missing resource.
    JsonNode unsupported = get("/v1/catalog/countries/ZZ", null, HttpStatus.BAD_REQUEST);
    assertThat(unsupported.at("/error/code").asText()).isEqualTo("UNSUPPORTED_COUNTRY");
  }

  @Test
  @DisplayName(
      "an administrator can add a category, its translation, and a service — no deployment")
  void categoryAddedByAdminIsImmediatelyBrowsable() {
    String suffix = uniqueSuffix();
    String categoryKey = "PET_CARE_" + suffix;
    String translationKey = "category.pet_care_" + suffix;
    String adminToken = devToken(List.of("ADMIN"), "IN");

    JsonNode created =
        post(
            "/v1/admin/catalog/categories",
            Map.of("key", categoryKey, "icon", "paw", "sort_order", 60),
            adminToken,
            HttpStatus.OK);
    UUID categoryId = UUID.fromString(created.at("/data/id").asText());

    // A category without a translation renders humanised ("Pet Care 12345678" from the key), which
    // is
    // readable but not the name a business wants. Setting it is a row, not a release.
    put(
        "/v1/admin/catalog/translations",
        Map.of("key", translationKey, "language_code", "en", "value", "Pet Care"),
        adminToken,
        HttpStatus.OK);

    UUID subcategoryId =
        UUID.fromString(
            post(
                    "/v1/admin/catalog/subcategories",
                    Map.of("category_id", categoryId.toString(), "key", "GROOMING_" + suffix),
                    adminToken,
                    HttpStatus.OK)
                .at("/data/id")
                .asText());

    post(
        "/v1/admin/catalog/services",
        Map.of(
            "subcategory_id",
            subcategoryId.toString(),
            "key",
            "grooming_" + suffix,
            "description_key",
            "service.grooming_" + suffix,
            "requires_onsite",
            true),
        adminToken,
        HttpStatus.OK);
    put(
        "/v1/admin/catalog/translations",
        Map.of(
            "key", "service.grooming_" + suffix, "language_code", "en", "value", "Grooming visit"),
        adminToken,
        HttpStatus.OK);

    // Read it back through the public endpoint. This is the assertion that makes the exit gate
    // real:
    // configuration written through the admin API is visible to an anonymous visitor.
    JsonNode tree = get("/v1/catalog/categories?locale=en", null, HttpStatus.OK);
    JsonNode added = firstWhere(tree.at("/data"), "id", categoryId.toString());
    assertThat(added).as("the new category is browsable").isNotNull();
    assertThat(added.path("name").asText()).isEqualTo("Pet Care");

    JsonNode groomingSubcategory =
        firstWhere(added.path("subcategories"), "key", "GROOMING_" + suffix);
    assertThat(groomingSubcategory).isNotNull();
    JsonNode grooming =
        firstWhere(groomingSubcategory.path("services"), "key", "grooming_" + suffix);
    assertThat(grooming.path("name").asText()).isEqualTo("Grooming visit");
    assertThat(grooming.path("requires_onsite").asBoolean()).isTrue();

    // The same key twice is a conflict the admin UI can explain, not a 500.
    JsonNode duplicate =
        post(
            "/v1/admin/catalog/categories",
            Map.of("key", categoryKey, "sort_order", 61),
            adminToken,
            HttpStatus.CONFLICT);
    assertThat(duplicate.at("/error/code").asText()).isEqualTo("DUPLICATE_REQUEST");

    // A key with lowercase letters is rejected: keys are machine identifiers referenced by
    // translation lookups, the AI platform's vocabulary and expert records.
    JsonNode badKey =
        post(
            "/v1/admin/catalog/categories",
            Map.of("key", "pet care", "sort_order", 62),
            adminToken,
            HttpStatus.BAD_REQUEST);
    assertThat(badKey.at("/error/code").asText()).isEqualTo("VALIDATION_ERROR");

    // A translation into a language that is not configured would be a row no client ever asks for.
    JsonNode badLanguage =
        put(
            "/v1/admin/catalog/translations",
            Map.of("key", translationKey, "language_code", "xx", "value", "Pet Care"),
            adminToken,
            HttpStatus.BAD_REQUEST);
    assertThat(badLanguage.at("/error/code").asText()).isEqualTo("VALIDATION_ERROR");

    // The translation coverage view is keyed by a dotted key, which Spring's path handling would
    // otherwise truncate at the first dot.
    JsonNode coverage =
        get("/v1/admin/catalog/translations/" + translationKey, adminToken, HttpStatus.OK);
    assertThat(coverage.at("/data").size()).isGreaterThan(0);
  }

  @Test
  @DisplayName("catalogue writes are closed to customers and to anonymous callers")
  void catalogWritesAreAuthorised() {
    Registered customer = register("IN", "en");

    JsonNode forbidden =
        post(
            "/v1/admin/catalog/categories",
            Map.of("key", "SNEAKY_CATEGORY", "sort_order", 99),
            customer.accessToken(),
            HttpStatus.FORBIDDEN);
    assertThat(forbidden.at("/error/code").asText()).isEqualTo("FORBIDDEN");

    // No token at all is a 401 — the endpoint exists and the caller is simply not identified.
    post(
        "/v1/admin/catalog/categories",
        Map.of("key", "SNEAKY_CATEGORY", "sort_order", 99),
        null,
        HttpStatus.UNAUTHORIZED);

    // A SUPPORT agent can read the catalogue but must not restructure it.
    String supportToken = devToken(List.of("SUPPORT"), "IN");
    get("/v1/admin/catalog/tree", supportToken, HttpStatus.FORBIDDEN);
  }

  // ------------------------------------------------------------------ helpers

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

  private static List<String> names(JsonNode array) {
    return array.findValuesAsText("name");
  }
}
