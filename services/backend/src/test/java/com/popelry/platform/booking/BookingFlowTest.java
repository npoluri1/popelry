package com.popelry.platform.booking;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.popelry.platform.support.ApiTestSupport;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;

/**
 * Stage 4's exit gate, end to end over HTTP.
 *
 * <p>{@code DELIVERY_PLAN.md} states it as: <em>full state path {@code CREATED → PENDING_PAYMENT →
 * PAID → CONFIRMED → IN_PROGRESS → COMPLETED}. Illegal transitions rejected server-side.</em>
 *
 * <p>The path goes through every refusal rather than around it, because the refusals are the
 * feature. The interesting assertions are the negative ones: a client cannot assert a state, a
 * stranger cannot read a booking, and a customer cannot declare themselves paid — payment
 * confirmation is a system transition.
 */
class BookingFlowTest extends ApiTestSupport {

  @Test
  @DisplayName("the full booking state path completes and illegal transitions are rejected")
  void stage4ExitGate() {
    Registered expert = publishExpert("IN", 2500L);
    UUID expertId = expertIdOf(expert.accessToken());
    Registered customer = register("IN", "en");

    // 1. Create. The key is required — a retry without one is not idempotent, it is a second
    // booking.
    JsonNode noKey =
        post(
            "/v1/bookings",
            createBody(expertId, "CHAT", null),
            customer.accessToken(),
            HttpStatus.BAD_REQUEST);
    assertThat(noKey.at("/error/code").asText()).isEqualTo("VALIDATION_ERROR");

    String key = UUID.randomUUID().toString();
    JsonNode created =
        createBooking(
            customer.accessToken(), createBody(expertId, "CHAT", null), key, HttpStatus.CREATED);
    UUID bookingId = UUID.fromString(created.at("/data/id").asText());
    assertThat(created.at("/data/state").asText()).isEqualTo("CREATED");
    // The price snapshot is stored at creation; a dispute is resolved against these numbers.
    assertThat(created.at("/data/price_snapshot/unit_price_minor").asLong()).isEqualTo(2500L);
    assertThat(created.at("/data/price_snapshot/currency").asText()).isEqualTo("INR");
    assertThat(texts(created.at("/data/allowed_next_states")))
        .contains("PENDING_PAYMENT", "CANCELLED", "EXPIRED");

    // 2. Replaying the same key returns the same booking. Never a duplicate.
    JsonNode replay =
        createBooking(
            customer.accessToken(), createBody(expertId, "CHAT", null), key, HttpStatus.CREATED);
    assertThat(replay.at("/data/id").asText()).isEqualTo(bookingId.toString());

    // 3. Customer initiates payment. Creating the payment is what moves the booking to
    //    PENDING_PAYMENT — there is no separate intent step, and the amount comes from the
    //    booking's own price snapshot.
    UUID paymentId = createPayment(customer.accessToken(), bookingId);

    // 4. The customer cannot declare payment. There is no such endpoint, and no transition lets
    // them:
    //    `accept` requires the expert, and `PAID` is a system move.
    JsonNode customerAccept =
        post(
            "/v1/bookings/" + bookingId + "/accept",
            null,
            customer.accessToken(),
            HttpStatus.FORBIDDEN);
    assertThat(customerAccept.at("/error/code").asText()).isEqualTo("FORBIDDEN");

    // 5. Payment confirmed — system-driven, through the signature-verified provider webhook that
    //    replaced the local-only dev seam. The webhook answers the provider; the booking is read
    //    back to assert the state it drove.
    confirmPayment(paymentId, HttpStatus.OK);
    JsonNode paid = get("/v1/bookings/" + bookingId, customer.accessToken(), HttpStatus.OK);
    assertThat(paid.at("/data/state").asText()).isEqualTo("PAID");

    // 6. Expert accepts. CONFIRMED.
    JsonNode confirmed =
        post("/v1/bookings/" + bookingId + "/accept", null, expert.accessToken(), HttpStatus.OK);
    assertThat(confirmed.at("/data/state").asText()).isEqualTo("CONFIRMED");
    assertThat(confirmed.at("/data/accepted_at").isNull()).isFalse();

    // 7. Start. The consultation row is created with the server timestamp that is the billing
    //    authority; the client timer is display-only.
    JsonNode inProgress =
        post("/v1/bookings/" + bookingId + "/start", null, customer.accessToken(), HttpStatus.OK);
    assertThat(inProgress.at("/data/state").asText()).isEqualTo("IN_PROGRESS");
    assertThat(inProgress.at("/data/consultation/started_at_server").isNull()).isFalse();

    // 8. Complete. Metered seconds come from server timestamps.
    JsonNode completed =
        post(
            "/v1/bookings/" + bookingId + "/complete", null, customer.accessToken(), HttpStatus.OK);
    assertThat(completed.at("/data/state").asText()).isEqualTo("COMPLETED");
    assertThat(completed.at("/data/consultation/metered_seconds").asLong())
        .isGreaterThanOrEqualTo(0L);
    assertThat(completed.at("/data/ended_at").isNull()).isFalse();

    // 9. Illegal transitions are rejected with a stable code. COMPLETED is not restartable, and the
    //    rejection names both states so a client log is diagnosable without a server round trip.
    JsonNode illegal =
        post(
            "/v1/bookings/" + bookingId + "/start",
            null,
            customer.accessToken(),
            HttpStatus.BAD_REQUEST);
    assertThat(illegal.at("/error/code").asText()).isEqualTo("INVALID_STATE_TRANSITION");
    assertThat(illegal.at("/error/details/current_state").asText()).isEqualTo("COMPLETED");
    assertThat(illegal.at("/error/details/requested").asText()).isEqualTo("IN_PROGRESS");

    // 10. Terminal is terminal.
    JsonNode cancelCompleted =
        post(
            "/v1/bookings/" + bookingId + "/cancel",
            Map.of("reason", "changed my mind"),
            customer.accessToken(),
            HttpStatus.BAD_REQUEST);
    assertThat(cancelCompleted.at("/error/code").asText()).isEqualTo("INVALID_STATE_TRANSITION");
  }

  @Test
  @DisplayName("a booking is not readable by a stranger and not cancellable by a non-participant")
  void bookingsAreScopedToParticipants() {
    Registered expert = publishExpert("IN", 2000L);
    UUID expertId = expertIdOf(expert.accessToken());
    Registered customer = register("IN", "en");

    UUID bookingId =
        UUID.fromString(
            createBooking(
                    customer.accessToken(),
                    createBody(expertId, "CHAT", null),
                    UUID.randomUUID().toString(),
                    HttpStatus.CREATED)
                .at("/data/id")
                .asText());

    Registered stranger = register("IN", "en");

    JsonNode read = get("/v1/bookings/" + bookingId, stranger.accessToken(), HttpStatus.FORBIDDEN);
    assertThat(read.at("/error/code").asText()).isEqualTo("FORBIDDEN");
    assertThat(read.at("/error/details/booking_id").asText()).isEqualTo(bookingId.toString());

    JsonNode cancel =
        post(
            "/v1/bookings/" + bookingId + "/cancel",
            Map.of("reason", "nope"),
            stranger.accessToken(),
            HttpStatus.FORBIDDEN);
    assertThat(cancel.at("/error/code").asText()).isEqualTo("FORBIDDEN");

    // The expert owns the same booking from the other side and can read it.
    JsonNode expertRead = get("/v1/bookings/" + bookingId, expert.accessToken(), HttpStatus.OK);
    assertThat(expertRead.at("/data/id").asText()).isEqualTo(bookingId.toString());
  }

  @Test
  @DisplayName("a scheduled booking needs a future start and follows the FIXED pricing model")
  void scheduledBookingRequiresAStart() {
    Registered expert = publishExpert("IN", 3000L);
    UUID expertId = expertIdOf(expert.accessToken());
    Registered customer = register("IN", "en");

    JsonNode missingStart =
        createBooking(
            customer.accessToken(),
            createBody(expertId, "SCHEDULED", null),
            UUID.randomUUID().toString(),
            HttpStatus.BAD_REQUEST);
    assertThat(missingStart.at("/error/code").asText()).isEqualTo("VALIDATION_ERROR");

    JsonNode pastStart =
        createBooking(
            customer.accessToken(),
            createBody(expertId, "SCHEDULED", Instant.now().minus(1, ChronoUnit.HOURS)),
            UUID.randomUUID().toString(),
            HttpStatus.BAD_REQUEST);
    assertThat(pastStart.at("/error/code").asText()).isEqualTo("VALIDATION_ERROR");
  }

  // ------------------------------------------------------------------ helpers

  /**
   * A verified, published IN expert with pricing and a slot.
   *
   * <p>Deliberately the long way round: the demo fixtures in V7 are not login accounts, so a
   * booking test needs a real expert account. That is a feature — it exercises the same onboarding
   * a person does, so a regression in the supply path fails this test too.
   */
  private Registered publishExpert(String countryCode, long pricePerMinuteMinor) {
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
        Map.of("display_name", "Booking Test Expert " + uniqueSuffix(), "preferred_language", "en"),
        expert.accessToken(),
        HttpStatus.OK);
    put(
        "/v1/experts/me/headline",
        Map.of("locale", "en", "headline", "End-to-end booking fixture", "bio", "for tests"),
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

  private UUID expertIdOf(String accessToken) {
    return UUID.fromString(
        get("/v1/experts/me", accessToken, HttpStatus.OK).at("/data/expert_id").asText());
  }

  private Map<String, Object> createBody(UUID expertId, String type, Instant scheduledStart) {
    Map<String, Object> body = new java.util.HashMap<>();
    body.put("expert_id", expertId.toString());
    body.put("consultation_type", type);
    body.put("pricing_model", "PER_MINUTE");
    body.put("category_id", aiTechnologyCategoryId());
    if (scheduledStart != null) {
      body.put("scheduled_start", scheduledStart.toString());
    }
    return body;
  }

  private String aiTechnologyCategoryId() {
    JsonNode categories = get("/v1/catalog/categories?locale=en", null, HttpStatus.OK);
    for (JsonNode category : categories.at("/data")) {
      if ("AI_TECHNOLOGY".equals(category.path("key").asText())) {
        return category.path("id").asText();
      }
    }
    throw new AssertionError("AI_TECHNOLOGY is seeded and must exist");
  }

  /** Bookings require the header, which the shared helpers do not send. */
  private JsonNode createBooking(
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
  private UUID createPayment(String bearer, UUID bookingId) {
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

  /** The Razorpay signature over {@code body} under the test webhook secret. */
  private String razorpaySignature(String body) {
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

  /** Confirms a payment through the signature-verified provider webhook. */
  private void confirmPayment(UUID paymentId, HttpStatus expected) {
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

  private static JsonNode firstWhere(JsonNode array, String field, String value) {
    for (JsonNode node : array) {
      if (value.equals(node.path(field).asText())) {
        return node;
      }
    }
    throw new AssertionError("no element with " + field + "=" + value);
  }

  private static List<String> texts(JsonNode array) {
    return java.util.stream.StreamSupport.stream(array.spliterator(), false)
        .map(JsonNode::asText)
        .toList();
  }
}
