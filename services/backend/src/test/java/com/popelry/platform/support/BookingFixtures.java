package com.popelry.platform.support;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;

/**
 * Booking fixtures shared by suites that need a live consultation.
 *
 * <p>Stage 7's call tests start from a booking in {@code IN_PROGRESS}, which means walking the whole
 * Stage 4 path — publish an expert, verify them, pay, accept, start. Duplicating that in every new
 * suite would make a Stage 4 regression fixable in one copy and broken in another, so it lives here
 * and both suites share it. {@code BookingFlowTest} keeps its own copy because it asserts the path
 * step by step; this class is for the suites that only want the destination.
 */
public abstract class BookingFixtures extends ApiTestSupport {

  /** A verified, published IN expert with pricing and a slot. */
  protected Registered publishExpert(String countryCode, long pricePerMinuteMinor) {
    Registered expert = register(countryCode, "en");
    JsonNode applied = post("/v1/experts/apply", Map.of(), expert.accessToken(), HttpStatus.OK);
    UUID expertId = UUID.fromString(applied.at("/data/expert_id").asText());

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

    Registered reviewerAccount = register(countryCode, "en");
    String reviewer = devToken(List.of("COUNTRY_ADMIN"), countryCode, reviewerAccount.userId());
    post(
        "/v1/admin/experts/verifications/" + verificationId + "/claim",
        Map.of(),
        reviewer,
        HttpStatus.OK);
    post(
        "/v1/admin/experts/" + expertId + "/verifications/" + verificationId + "/decision",
        Map.of("approve", true, "notes", "identity checked"),
        reviewer,
        HttpStatus.OK);

    patch(
        "/v1/profile",
        Map.of("display_name", "Fixture Expert " + uniqueSuffix(), "preferred_language", "en"),
        expert.accessToken(),
        HttpStatus.OK);
    put(
        "/v1/experts/me/headline",
        Map.of("locale", "en", "headline", "Shared fixture expert", "bio", "for tests"),
        expert.accessToken(),
        HttpStatus.OK);

    JsonNode skills = get("/v1/catalog/skills?locale=en", null, HttpStatus.OK);
    String pythonSkillId = firstWhere(skills.at("/data"), "key", "python").path("id").asText();
    put(
        "/v1/experts/me/skills",
        Map.of("skills", List.of(Map.of("skill_id", pythonSkillId, "proficiency_level", 5))),
        expert.accessToken(),
        HttpStatus.OK);
    put(
        "/v1/experts/me/languages",
        Map.of("languages", List.of(Map.of("language_code", "en", "fluency", "FLUENT"))),
        expert.accessToken(),
        HttpStatus.OK);
    patch(
        "/v1/experts/me",
        Map.of("pricing_model", "PER_MINUTE", "price_per_minute_minor", pricePerMinuteMinor),
        expert.accessToken(),
        HttpStatus.OK);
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
    post("/v1/experts/me/publish", Map.of(), expert.accessToken(), HttpStatus.OK);
    return expert;
  }

  protected UUID expertIdOf(String accessToken) {
    return UUID.fromString(
        get("/v1/experts/me", accessToken, HttpStatus.OK).at("/data/expert_id").asText());
  }

  /** Creates a booking and returns its id. */
  protected UUID createBooking(Registered customer, UUID expertId) {
    String key = UUID.randomUUID().toString();
    JsonNode created =
        createBooking(
            customer.accessToken(), createBody(expertId), key, HttpStatus.CREATED);
    return UUID.fromString(created.at("/data/id").asText());
  }

  /** Walks {@code CREATED → ... → IN_PROGRESS} and returns the booking id. */
  protected UUID inProgressBooking(Registered customer, Registered expert, UUID expertId) {
    UUID bookingId = createBooking(customer, expertId);
    UUID paymentId = createPayment(customer.accessToken(), bookingId);
    confirmPayment(paymentId, HttpStatus.OK);
    post("/v1/bookings/" + bookingId + "/accept", null, expert.accessToken(), HttpStatus.OK);
    post("/v1/bookings/" + bookingId + "/start", null, customer.accessToken(), HttpStatus.OK);
    return bookingId;
  }

  /** Walks {@code CREATED → ... → COMPLETED} and returns the booking id. */
  protected UUID completedBooking(Registered customer, Registered expert, UUID expertId) {
    UUID bookingId = inProgressBooking(customer, expert, expertId);
    post("/v1/bookings/" + bookingId + "/complete", null, customer.accessToken(), HttpStatus.OK);
    return bookingId;
  }

  protected Map<String, Object> createBody(UUID expertId) {
    Map<String, Object> body = new HashMap<>();
    body.put("expert_id", expertId.toString());
    body.put("consultation_type", "CHAT");
    body.put("pricing_model", "PER_MINUTE");
    body.put("category_id", aiTechnologyCategoryId());
    return body;
  }

  protected String aiTechnologyCategoryId() {
    JsonNode categories = get("/v1/catalog/categories?locale=en", null, HttpStatus.OK);
    for (JsonNode category : categories.at("/data")) {
      if ("AI_TECHNOLOGY".equals(category.path("key").asText())) {
        return category.path("id").asText();
      }
    }
    throw new AssertionError("AI_TECHNOLOGY is seeded and must exist");
  }

  /** Bookings require the header, which the shared helpers do not send. */
  protected JsonNode createBooking(
      String bearer, Object body, String idempotencyKey, HttpStatus expected) {
    HttpHeaders headers = new HttpHeaders();
    headers.setContentType(MediaType.APPLICATION_JSON);
    headers.setBearerAuth(bearer);
    headers.set("Idempotency-Key", idempotencyKey);
    ResponseEntity<JsonNode> response =
        rest.exchange(
            "/v1/bookings", HttpMethod.POST, new HttpEntity<>(body, headers), JsonNode.class);
    assertThat(response.getStatusCode())
        .as("POST /v1/bookings -> %s", response.getBody())
        .isEqualTo(expected);
    return response.getBody();
  }

  /** Creates the payment for a booking; the booking moves to PENDING_PAYMENT as part of it. */
  protected UUID createPayment(String bearer, UUID bookingId) {
    HttpHeaders headers = new HttpHeaders();
    headers.setContentType(MediaType.APPLICATION_JSON);
    headers.setBearerAuth(bearer);
    headers.set("Idempotency-Key", UUID.randomUUID().toString());
    ResponseEntity<JsonNode> response =
        rest.exchange(
            "/v1/payments",
            HttpMethod.POST,
            new HttpEntity<>(Map.of("booking_id", bookingId.toString()), headers),
            JsonNode.class);
    assertThat(response.getStatusCode()).as("payment create").isEqualTo(HttpStatus.CREATED);
    JsonNode pending = get("/v1/bookings/" + bookingId, bearer, HttpStatus.OK);
    assertThat(pending.at("/data/state").asText()).isEqualTo("PENDING_PAYMENT");
    return UUID.fromString(response.getBody().at("/data/id").asText());
  }

  /** Confirms a payment through the signature-verified provider webhook. */
  protected void confirmPayment(UUID paymentId, HttpStatus expected) {
    String body = "{\"payment_id\":\"" + paymentId + "\",\"event\":\"payment.captured\"}";
    HttpHeaders headers = new HttpHeaders();
    headers.setContentType(MediaType.APPLICATION_JSON);
    headers.set("X-Razorpay-Signature", razorpaySignature(body));
    ResponseEntity<JsonNode> response =
        rest.exchange(
            "/v1/webhooks/payments/razorpay",
            HttpMethod.POST,
            new HttpEntity<>(body, headers),
            JsonNode.class);
    assertThat(response.getStatusCode())
        .as("webhook -> %s", response.getBody())
        .isEqualTo(expected);
  }

  /** The Razorpay signature over {@code body} under the test webhook secret. */
  protected String razorpaySignature(String body) {
    try {
      javax.crypto.Mac mac = javax.crypto.Mac.getInstance("HmacSHA256");
      mac.init(
          new javax.crypto.spec.SecretKeySpec(
              "test-razorpay-webhook-secret".getBytes(java.nio.charset.StandardCharsets.UTF_8),
              "HmacSHA256"));
      return java.util.HexFormat.of()
          .formatHex(mac.doFinal(body.getBytes(java.nio.charset.StandardCharsets.UTF_8)));
    } catch (java.security.GeneralSecurityException cannotHappen) {
      throw new IllegalStateException("HMAC-SHA256 unavailable", cannotHappen);
    }
  }

  protected static JsonNode firstWhere(JsonNode array, String field, String value) {
    for (JsonNode node : array) {
      if (value.equals(node.path(field).asText())) {
        return node;
      }
    }
    throw new AssertionError("no element with " + field + "=" + value);
  }
}
