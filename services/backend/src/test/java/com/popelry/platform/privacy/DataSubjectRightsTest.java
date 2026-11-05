package com.popelry.platform.privacy;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.popelry.platform.support.ApiTestSupport;
import java.time.OffsetDateTime;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * Stage 9's data-subject rights over real HTTP.
 *
 * <p>The gates:
 *
 * <ul>
 *   <li>the subject is the token — a caller can never name somebody else, in the body or in a
 *       header;
 *   <li>the export contains the subject's own data and does not contain credentials, because nobody
 *       reviews an access request's output;
 *   <li>every request is tracked, so the right is evidenced rather than merely exercised;
 *   <li>erasure anonymises the identity and revokes the sessions that would otherwise still work;
 *   <li>erasure leaves consent evidence and money alone — that is what makes it lawful;
 *   <li>erasure is idempotent.
 * </ul>
 */
class DataSubjectRightsTest extends ApiTestSupport {

  @Autowired private JdbcTemplate jdbc;
  @Autowired private ObjectMapper mapper;

  @Test
  @DisplayName("export serves the caller's own data without credentials, and records the request")
  void exportServesOwnData() throws Exception {
    Registered subject = register("IN", "en");
    // A consent row, so the export has something the erasure rules care about.
    post(
        "/v1/consents",
        Map.of("purpose", "AI_PROCESSING", "granted", true, "source", "SETTINGS"),
        subject.accessToken(),
        HttpStatus.CREATED);

    JsonNode response = post("/v1/privacy/export", null, subject.accessToken(), HttpStatus.OK);

    // The echoed user id is what lets a caller see the request was served for *them*.
    assertThat(response.at("/data/user_id").asText()).isEqualTo(subject.userId().toString());
    UUID requestId = UUID.fromString(response.at("/data/request_id").asText());

    // The request is in the compliance queue with a due date, not just in a log line.
    assertThat(
            jdbc.queryForObject(
                "SELECT request_type FROM data_requests WHERE id = ?", String.class, requestId))
        .isEqualTo("ACCESS");
    assertThat(
            jdbc.queryForObject(
                "SELECT status FROM data_requests WHERE id = ?", String.class, requestId))
        .as("a completed export closes its own request")
        .isEqualTo("COMPLETED");

    JsonNode data = mapper.readTree(response.at("/data/data").asText());

    // Their own data.
    assertThat(data.at("/account/email").asText()).isEqualTo(subject.email());
    assertThat(data.at("/account/phone").asText()).isEqualTo(subject.phone());
    assertThat(data.at("/user_id").asText()).isEqualTo(subject.userId().toString());

    // Consent history in full: the subject is entitled to it.
    assertThat(data.at("/consents").size()).isPositive();
    boolean sawConsent = false;
    for (JsonNode consent : data.at("/consents")) {
      if ("AI_PROCESSING".equals(consent.path("purpose").asText())) {
        sawConsent = true;
        assertThat(consent.path("policy_version").asText()).isNotBlank();
      }
    }
    assertThat(sawConsent).as("the consent trail is in the export").isTrue();

    // The collections that exist even when empty must still be present — an absent key is
    // ambiguous between "none" and "not collected".
    for (String section :
        new String[] {
          "account",
          "profile",
          "consents",
          "bookings",
          "reviews",
          "ai_history",
          "notifications",
          "messages"
        }) {
      assertThat(data.has(section)).as("export section %s", section).isTrue();
    }

    // Credentials never appear. Not in the account section, and not anywhere in the artefact:
    // an access request is uniquely bad at this, because nobody reviews its output.
    String raw = response.at("/data/data").asText();
    for (String forbidden :
        new String[] {
          "password_hash", "mfa_secret", "totp_secret", "signing_key", "erasure_reason"
        }) {
      assertThat(raw).as("the export must not contain %s", forbidden).doesNotContain(forbidden);
    }
  }

  @Test
  @DisplayName("one subject cannot read or erase another, and an anonymous caller is refused")
  void identityComesFromTheToken() {
    Registered victim = register("IN", "en");
    Registered attacker = register("IN", "en");

    // An x-user-id header is ignored, exactly like the body would be. This is the header the
    // clients used to send and nothing ever checked.
    JsonNode spoofed = postAsUser("/v1/privacy/export", null, attacker.accessToken(), victim);
    assertThat(spoofed.at("/data/user_id").asText())
        .as("naming somebody else in a header must not change whose data comes back")
        .isEqualTo(attacker.userId().toString());

    // Naming somebody else in the body does not work either.
    JsonNode inBody =
        post(
            "/v1/privacy/erase",
            Map.of("user_id", victim.userId().toString()),
            attacker.accessToken(),
            HttpStatus.OK);
    assertThat(inBody.at("/data/user_id").asText()).isEqualTo(attacker.userId().toString());
    assertThat(anonymisedAt(victim.userId())).as("the victim is untouched").isNull();
    assertThat(status(victim.userId())).as("the victim is untouched").isNotEqualTo("DELETED");

    // No token at all.
    post("/v1/privacy/export", null, null, HttpStatus.UNAUTHORIZED);
    post("/v1/privacy/erase", null, null, HttpStatus.UNAUTHORIZED);
  }

  @Test
  @DisplayName("erasure anonymises, revokes sessions, keeps consent evidence, and is idempotent")
  void erasureAnonymisesAndPreservesEvidence() {
    Registered subject = register("IN", "en");
    post(
        "/v1/consents",
        Map.of("purpose", "AI_PROCESSING", "granted", true, "source", "SETTINGS"),
        subject.accessToken(),
        HttpStatus.CREATED);
    long consentsBefore =
        jdbc.queryForObject(
            "SELECT count(*) FROM consents WHERE user_id = ?", Long.class, subject.userId());
    assertThat(consentsBefore).isPositive();

    JsonNode response = post("/v1/privacy/erase", null, subject.accessToken(), HttpStatus.OK);
    assertThat(response.at("/data/already_erased").asBoolean()).isFalse();
    assertThat(response.at("/data/user_id").asText()).isEqualTo(subject.userId().toString());

    UUID requestId = UUID.fromString(response.at("/data/request_id").asText());
    assertThat(
            jdbc.queryForObject(
                "SELECT request_type FROM data_requests WHERE id = ?", String.class, requestId))
        .isEqualTo("ERASURE");

    // Identity is gone: the old address is replaced by a derived, non-routable one.
    assertThat(anonymisedAt(subject.userId())).isNotNull();
    assertThat(status(subject.userId())).isEqualTo("DELETED");
    assertThat(email(subject.userId()))
        .as("the original address must not survive the erasure")
        .isNotEqualTo(subject.email());
    assertThat(
            jdbc.queryForObject(
                "SELECT phone FROM users WHERE id = ?", String.class, subject.userId()))
        .as("users carries CHECK (email IS NOT NULL OR phone IS NOT NULL); email is kept for that")
        .isNull();

    // Sessions die with the identity. A refresh token that still worked after an erasure would be a
    // live credential for someone who asked to stop existing.
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM refresh_tokens WHERE user_id = ? AND revoked_at IS NULL",
                Long.class,
                subject.userId()))
        .isZero();
    post(
        "/v1/auth/refresh",
        Map.of("refresh_token", subject.refreshToken()),
        null,
        HttpStatus.UNAUTHORIZED);

    // Consent evidence outlives the person: it is the record of what they agreed to, and rewriting
    // it is what would make the erasure unlawful rather than incomplete.
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM consents WHERE user_id = ?", Long.class, subject.userId()))
        .as("erasure must not rewrite consent evidence")
        .isEqualTo(consentsBefore);

    // The erasure is itself auditable.
    assertThat(erasureEvents(subject.userId()))
        .as("an erasure nobody can account for afterwards is not evidence")
        .isPositive();

    // ---------------- idempotent ----------------
    // A subject who presses the button twice has succeeded twice; a second erasure *event* would be
    // a false record.
    JsonNode again = post("/v1/privacy/erase", null, subject.accessToken(), HttpStatus.OK);
    assertThat(again.at("/data/already_erased").asBoolean()).isTrue();
    assertThat(erasureEvents(subject.userId())).as("no second erasure event").isEqualTo(1L);
  }

  // ------------------------------------------------------------------ helpers

  /** POST with a spoofed {@code x-user-id} header, which must change nothing. */
  private JsonNode postAsUser(String path, Object body, String bearer, Registered claimed) {
    HttpHeaders headers = new HttpHeaders();
    headers.setContentType(MediaType.APPLICATION_JSON);
    headers.setBearerAuth(bearer);
    headers.set("x-user-id", claimed.userId().toString());
    ResponseEntity<JsonNode> response =
        rest.exchange(path, HttpMethod.POST, new HttpEntity<>(body, headers), JsonNode.class);
    assertThat(response.getStatusCode()).as("POST %s", path).isEqualTo(HttpStatus.OK);
    return response.getBody();
  }

  private long erasureEvents(UUID userId) {
    return jdbc.queryForObject(
        "SELECT count(*) FROM audit_logs WHERE actor_user_id = ? AND action = 'USER_ERASURE'",
        Long.class,
        userId);
  }

  private OffsetDateTime anonymisedAt(UUID userId) {
    return jdbc.queryForObject(
        "SELECT anonymized_at FROM users WHERE id = ?", OffsetDateTime.class, userId);
  }

  private String status(UUID userId) {
    return jdbc.queryForObject("SELECT status FROM users WHERE id = ?", String.class, userId);
  }

  private String email(UUID userId) {
    return jdbc.queryForObject("SELECT email FROM users WHERE id = ?", String.class, userId);
  }
}
