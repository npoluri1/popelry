package com.popelry.platform.consultation;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.popelry.platform.support.ApiTestSupport;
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
 * Stages 6, 8 and 9 over real HTTP, on one scenario: a booking driven to COMPLETED by its customer
 * and expert.
 *
 * <p>Stage 6's gate is reconnect-without-loss (replay from a sequence); Stage 8's gates are the
 * anti-gaming refusals (self-review, duplicate, non-completed) plus CRITICAL auto-escalation; Stage
 * 9's gate is a purpose-bound, versioned, revocable consent trail.
 */
class ChatReviewConsentFlowTest extends ApiTestSupport {

  @Test
  @DisplayName(
      "chat replays from a sequence, reviews refuse gaming, complaints escalate, consents version")
  void stage6and8and9() {
    Scenario scenario = completedScenario();
    String customer = scenario.customer().accessToken();
    String expert = scenario.expert().accessToken();
    UUID bookingId = scenario.bookingId();

    // ---------------- Stage 6: send, read, replay ----------------
    JsonNode first =
        post(
            "/v1/bookings/" + bookingId + "/messages",
            Map.of("body", "Hello, I can see the issue from your description"),
            customer,
            HttpStatus.OK);
    assertThat(first.at("/data/message_id").asText()).isNotBlank();

    JsonNode second =
        post(
            "/v1/bookings/" + bookingId + "/messages",
            Map.of("body", "Great — let's start"),
            expert,
            HttpStatus.OK);
    assertThat(second.at("/data/message_id").asText()).isNotBlank();

    // An off-platform contact attempt is warned about, not blocked.
    JsonNode warned =
        post(
            "/v1/bookings/" + bookingId + "/messages",
            Map.of("body", "ping me on WhatsApp, my number is 9876543210"),
            customer,
            HttpStatus.OK);
    assertThat(texts(warned.at("/data/warnings")))
        .contains("PHONE_NUMBER_DETECTED", "EXTERNAL_LINK_DETECTED");

    // A stranger cannot read or write the conversation.
    Registered stranger = register("IN", "en");
    JsonNode refused =
        post(
            "/v1/bookings/" + bookingId + "/messages",
            Map.of("body", "hello?"),
            stranger.accessToken(),
            HttpStatus.FORBIDDEN);
    assertThat(refused.at("/error/code").asText()).isEqualTo("FORBIDDEN");
    get("/v1/bookings/" + bookingId + "/messages", stranger.accessToken(), HttpStatus.FORBIDDEN);

    // Full read.
    JsonNode all = get("/v1/bookings/" + bookingId + "/messages", customer, HttpStatus.OK);
    int total = all.at("/data").size();
    assertThat(total).isGreaterThanOrEqualTo(3);

    // Replay from the first message's sequence: reconnect without loss.
    long firstSeq = all.at("/data/0/sequence_no").asLong();
    JsonNode replayed =
        get(
            "/v1/bookings/" + bookingId + "/messages?after_sequence=" + firstSeq,
            customer,
            HttpStatus.OK);
    assertThat(replayed.at("/data").size()).isEqualTo(total - 1);
    assertThat(replayed.at("/data/0/sequence_no").asLong()).isGreaterThan(firstSeq);

    // -------- Stage 6 / B1: the internal surface the realtime gateway's store calls --------
    // Participants + current sequence in one call, so a join is not two round trips with a
    // race between them.
    JsonNode internalParticipants =
        internal(
            HttpMethod.GET,
            "/internal/chat/bookings/" + bookingId + "/participants",
            null,
            HttpStatus.OK);
    assertThat(internalParticipants.get("participants").size()).isEqualTo(2);
    long internalSeq = internalParticipants.get("current_seq").asLong();
    assertThat(internalSeq).isGreaterThanOrEqualTo(total);

    // The gateway appends on behalf of a participant and receives the database's own identity —
    // the same sequence the REST replay would return, not a counter the gateway invented.
    UUID expertUserId = scenario.expert().userId();
    JsonNode appended =
        internal(
            HttpMethod.POST,
            "/internal/chat/bookings/" + bookingId + "/messages",
            Map.of("sender_id", expertUserId.toString(), "body", "internal append"),
            HttpStatus.CREATED);
    assertThat(appended.get("sequence_no").asLong()).isGreaterThan(internalSeq);
    assertThat(appended.get("id").asText()).isNotBlank();

    // The internal append re-checks the sender: a non-participant is refused exactly as a customer
    // would be, so a gateway bug cannot write on someone else's behalf.
    internal(
        HttpMethod.POST,
        "/internal/chat/bookings/" + bookingId + "/messages",
        Map.of("sender_id", stranger.userId().toString(), "body", "not mine"),
        HttpStatus.FORBIDDEN);

    // Unknown conversation is a 404, not an empty success that would let the gateway believe it
    // joined a room.
    internal(
        HttpMethod.GET,
        "/internal/chat/bookings/" + UUID.randomUUID() + "/participants",
        null,
        HttpStatus.NOT_FOUND);

    // ---------------- Stage 6 / B2: attachments — presign → moderate → attach ----------------
    // Policy is checked before a URL is minted: an unsupported type and an oversized file are
    // refused while presigning, not after the bytes have been uploaded.
    post(
        "/v1/bookings/" + bookingId + "/attachments/presign",
        Map.of("filename", "clip.exe", "mime_type", "application/x-msdownload", "size_bytes", 100),
        customer,
        HttpStatus.BAD_REQUEST);
    post(
        "/v1/bookings/" + bookingId + "/attachments/presign",
        Map.of("filename", "huge.pdf", "mime_type", "application/pdf", "size_bytes", 50_000_000),
        customer,
        HttpStatus.BAD_REQUEST);

    JsonNode presigned =
        post(
            "/v1/bookings/" + bookingId + "/attachments/presign",
            Map.of("filename", "report.pdf", "mime_type", "application/pdf", "size_bytes", 2048),
            customer,
            HttpStatus.CREATED);
    String attachmentId = presigned.at("/data/attachment_id").asText();
    assertThat(attachmentId).isNotBlank();
    // The URL is a real presigned PUT to the configured bucket; the backend never sees the bytes.
    assertThat(presigned.at("/data/upload_url").asText()).contains("popelry-test-attachments");

    // A non-participant cannot even mint an upload.
    post(
        "/v1/bookings/" + bookingId + "/attachments/presign",
        Map.of("filename", "x.pdf", "mime_type", "application/pdf", "size_bytes", 10),
        stranger.accessToken(),
        HttpStatus.FORBIDDEN);

    // Completion is moderation: PENDING → APPROVED.
    JsonNode approved =
        post(
            "/v1/bookings/" + bookingId + "/attachments/" + attachmentId + "/complete",
            Map.of("mime_type", "application/pdf"),
            customer,
            HttpStatus.OK);
    assertThat(approved.at("/data/moderation_status").asText()).isEqualTo("APPROVED");

    // Only an approved attachment attaches, and it links to a real message in the room.
    String messageId = first.at("/data/message_id").asText();
    JsonNode attached =
        post(
            "/v1/bookings/" + bookingId + "/attachments/" + attachmentId + "/attach",
            Map.of("message_id", messageId),
            customer,
            HttpStatus.OK);
    assertThat(attached.at("/data/message_id").asText()).isEqualTo(messageId);

    // A declared type that disagrees with the signed type is rejected, and a rejected attachment
    // cannot be attached — the moderation gate is not advisory.
    JsonNode rejectedPresign =
        post(
            "/v1/bookings/" + bookingId + "/attachments/presign",
            Map.of("filename", "photo.png", "mime_type", "image/png", "size_bytes", 1024),
            customer,
            HttpStatus.CREATED);
    String rejectedId = rejectedPresign.at("/data/attachment_id").asText();
    JsonNode rejected =
        post(
            "/v1/bookings/" + bookingId + "/attachments/" + rejectedId + "/complete",
            Map.of("mime_type", "application/pdf"),
            customer,
            HttpStatus.OK);
    assertThat(rejected.at("/data/moderation_status").asText()).isEqualTo("REJECTED");
    JsonNode attachRefused =
        post(
            "/v1/bookings/" + bookingId + "/attachments/" + rejectedId + "/attach",
            Map.of("message_id", messageId),
            customer,
            HttpStatus.UNPROCESSABLE_ENTITY);
    assertThat(attachRefused.at("/error/code").asText()).isEqualTo("CONTENT_MODERATION_FAILED");

    // ---------------- Stage 8: reviews with anti-gaming ----------------
    // An expert cannot review their own session.
    JsonNode selfReview =
        post(
            "/v1/bookings/" + bookingId + "/review",
            Map.of(
                "expertise_rating",
                5,
                "communication_rating",
                5,
                "punctuality_rating",
                5,
                "value_rating",
                5,
                "overall_rating",
                5),
            expert,
            HttpStatus.FORBIDDEN);
    assertThat(selfReview.at("/error/code").asText()).isEqualTo("FORBIDDEN");

    // The customer's review is accepted and moves the booking to REVIEWED.
    JsonNode review =
        post(
            "/v1/bookings/" + bookingId + "/review",
            Map.of(
                "expertise_rating",
                5,
                "communication_rating",
                4,
                "punctuality_rating",
                5,
                "value_rating",
                4,
                "overall_rating",
                5,
                "comment",
                "Excellent session"),
            customer,
            HttpStatus.CREATED);
    assertThat(review.at("/data/overall_rating").asInt()).isEqualTo(5);

    JsonNode bookingAfter = get("/v1/bookings/" + bookingId, customer, HttpStatus.OK);
    assertThat(bookingAfter.at("/data/state").asText()).isEqualTo("REVIEWED");

    // A duplicate review is a 409, never a second row.
    JsonNode duplicate =
        post(
            "/v1/bookings/" + bookingId + "/review",
            Map.of(
                "expertise_rating",
                1,
                "communication_rating",
                1,
                "punctuality_rating",
                1,
                "value_rating",
                1,
                "overall_rating",
                1),
            customer,
            HttpStatus.CONFLICT);
    assertThat(duplicate.at("/error/code").asText()).isEqualTo("DUPLICATE_REQUEST");

    // ---------------- Stage 8: complaints ----------------
    JsonNode normal =
        post(
            "/v1/complaints",
            Map.of(
                "booking_id",
                bookingId.toString(),
                "category",
                "QUALITY",
                "severity",
                "MEDIUM",
                "description",
                "Session was shorter than booked"),
            customer,
            HttpStatus.CREATED);
    assertThat(normal.at("/data/status").asText()).isEqualTo("OPEN");

    JsonNode critical =
        post(
            "/v1/complaints",
            Map.of(
                "category",
                "HARASSMENT",
                "severity",
                "CRITICAL",
                "description",
                "The expert sent threatening messages after the session"),
            customer,
            HttpStatus.CREATED);
    assertThat(critical.at("/data/status").asText()).isEqualTo("ESCALATED");

    // ---------------- Stage 9: consents ----------------
    JsonNode granted =
        post(
            "/v1/consents",
            Map.of("purpose", "AI_PROCESSING", "granted", true, "source", "SETTINGS"),
            customer,
            HttpStatus.CREATED);
    assertThat(granted.at("/data/policy_version").asText()).isNotBlank();
    assertThat(granted.at("/data/active").asBoolean()).isTrue();

    // Withdrawal appends a new record; current() reflects it.
    post(
        "/v1/consents",
        Map.of("purpose", "AI_PROCESSING", "granted", false, "source", "SETTINGS"),
        customer,
        HttpStatus.CREATED);
    JsonNode current = get("/v1/consents", customer, HttpStatus.OK);
    boolean aiActive = false;
    for (JsonNode node : current.at("/data")) {
      if ("AI_PROCESSING".equals(node.path("purpose").asText())) {
        aiActive = node.path("active").asBoolean();
      }
    }
    assertThat(aiActive).as("withdrawn consent is not active").isFalse();

    // An unknown purpose is refused, not silently stored.
    JsonNode badPurpose =
        post(
            "/v1/consents",
            Map.of("purpose", "WHATEVER", "granted", true),
            customer,
            HttpStatus.BAD_REQUEST);
    assertThat(badPurpose.at("/error/code").asText()).isEqualTo("VALIDATION_ERROR");
  }

  // ------------------------------------------------------------------ scenario

  /** Drives an authenticated internal call with the service token the filter expects. */
  private JsonNode internal(HttpMethod method, String path, Object body, HttpStatus expected) {
    HttpHeaders headers = new HttpHeaders();
    headers.setContentType(MediaType.APPLICATION_JSON);
    headers.set("X-Internal-Call", "ai-platform");
    ResponseEntity<JsonNode> response =
        rest.exchange(path, method, new HttpEntity<>(body, headers), JsonNode.class);
    assertThat(response.getStatusCode()).as("internal %s %s", method, path).isEqualTo(expected);
    return response.getBody();
  }

  private record Scenario(Registered customer, Registered expert, UUID bookingId) {}

  /**
   * Builds a COMPLETED booking by driving register → onboard expert → book → pay → start →
   * complete.
   */
  private Scenario completedScenario() {
    Registered expert = register("IN", "en");
    JsonNode applied = post("/v1/experts/apply", Map.of(), expert.accessToken(), HttpStatus.OK);
    UUID expertId = UUID.fromString(applied.at("/data/expert_id").asText());

    JsonNode document =
        post(
            "/v1/experts/me/documents",
            Map.of(
                "doc_type",
                "GOVERNMENT_ID",
                "storage_key",
                "experts/" + expertId + "/id.pdf",
                "original_filename",
                "id.pdf",
                "mime_type",
                "application/pdf"),
            expert.accessToken(),
            HttpStatus.OK);
    UUID verificationId = UUID.fromString(document.at("/data/verification_id").asText());
    Registered reviewerAccount = register("IN", "en");
    String reviewer = devToken(List.of("COUNTRY_ADMIN"), "IN", reviewerAccount.userId());
    post(
        "/v1/admin/experts/verifications/" + verificationId + "/claim",
        Map.of(),
        reviewer,
        HttpStatus.OK);
    post(
        "/v1/admin/experts/" + expertId + "/verifications/" + verificationId + "/decision",
        Map.of("approve", true, "notes", "ok"),
        reviewer,
        HttpStatus.OK);

    patch(
        "/v1/profile",
        Map.of("display_name", "Flow Test Expert " + uniqueSuffix(), "preferred_language", "en"),
        expert.accessToken(),
        HttpStatus.OK);
    put(
        "/v1/experts/me/headline",
        Map.of("locale", "en", "headline", "Flow test", "bio", "test"),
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
        Map.of("pricing_model", "PER_MINUTE", "price_per_minute_minor", 2000),
        expert.accessToken(),
        HttpStatus.OK);
    post(
        "/v1/experts/me/slots",
        Map.of(
            "kind",
            "RECURRING_SLOT",
            "day_of_week",
            4,
            "start_time",
            "09:00",
            "end_time",
            "13:00",
            "timezone",
            "Asia/Kolkata"),
        expert.accessToken(),
        HttpStatus.OK);
    post("/v1/experts/me/publish", Map.of(), expert.accessToken(), HttpStatus.OK);

    Registered customer = register("IN", "en");
    String categoryId = aiTechnologyCategoryId();
    UUID bookingId =
        UUID.fromString(
            createBooking(
                    customer.accessToken(),
                    Map.of(
                        "expert_id",
                        expertId.toString(),
                        "consultation_type",
                        "CHAT",
                        "pricing_model",
                        "PER_MINUTE",
                        "category_id",
                        categoryId),
                    UUID.randomUUID().toString(),
                    HttpStatus.CREATED)
                .at("/data/id")
                .asText());

    // Pay through the booking + payment lifecycle. Creating the payment performs the
    // CREATED -> PENDING_PAYMENT transition itself, so no separate payment-intent call here.
    UUID paymentId = createPayment(customer.accessToken(), bookingId);
    confirmViaWebhook(paymentId);
    post("/v1/bookings/" + bookingId + "/accept", null, expert.accessToken(), HttpStatus.OK);
    post("/v1/bookings/" + bookingId + "/start", null, customer.accessToken(), HttpStatus.OK);
    post("/v1/bookings/" + bookingId + "/complete", null, customer.accessToken(), HttpStatus.OK);

    return new Scenario(customer, expert, bookingId);
  }

  // ------------------------------------------------------------------ helpers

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
  private void confirmViaWebhook(UUID paymentId) {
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
    assertThat(response.getStatusCode()).as("webhook confirm").isEqualTo(HttpStatus.OK);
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

  private static List<String> texts(JsonNode array) {
    if (array == null || !array.isArray()) return List.of();
    return java.util.stream.StreamSupport.stream(array.spliterator(), false)
        .map(JsonNode::asText)
        .toList();
  }

  private static JsonNode firstWhere(JsonNode array, String field, String value) {
    for (JsonNode node : array) {
      if (value.equals(node.path(field).asText())) return node;
    }
    throw new AssertionError("no element with " + field + "=" + value);
  }
}
