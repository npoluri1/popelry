package com.popelry.platform.payment;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.popelry.platform.support.ApiTestSupport;
import java.time.LocalTime;
import java.util.HashMap;
import java.util.List;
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
 * Stage 5's exit gate, end to end over HTTP.
 *
 * <p>{@code DELIVERY_PLAN.md} states it as: <em>idempotent charge (retry never double-charges),
 * balanced ledger, refund posts reversing entries. Independent review of the ledger before
 * proceeding.</em>
 *
 * <p>The first three are asserted here against real database state. The independent review is a
 * human gate and stays open in {@code STAGE_5_STATUS.md} — a test asserting "review done" would be
 * the review, and it would also be worthless.
 *
 * <p>The assertions that matter are the accounting ones: a replayed capture adds no ledger legs,
 * debits equal credits after both charge and refund, and a reversal moves the customer payable by
 * exactly the refund amount. Response codes alone would pass while the ledger quietly drifted.
 */
class PaymentFlowTest extends ApiTestSupport {

  private static final String RAZORPAY_SECRET = "test-razorpay-webhook-secret";

  @Autowired private JdbcTemplate jdbc;

  @Test
  @DisplayName("a retried capture never double-charges and the ledger stays balanced")
  void stage5ExitGate() {
    Scenario scenario = paidScenario();
    UUID paymentId = scenario.paymentId();

    JsonNode payment =
        get("/v1/payments/" + paymentId, scenario.customer().accessToken(), HttpStatus.OK);
    assertThat(payment.at("/data/status").asText()).isEqualTo("CAPTURED");
    String currency = payment.at("/data/currency").asText();

    long legsBefore = legCount();
    long chargeLegs = legsForPayment(paymentId);
    assertThat(chargeLegs).as("the charge posted its legs").isGreaterThanOrEqualTo(2);

    // The retry path: capturing again is the same charge, not a second one.
    postCapture(paymentId, scenario.customer().accessToken(), HttpStatus.OK);
    assertThat(legsForPayment(paymentId))
        .as("a replayed capture adds no ledger legs")
        .isEqualTo(chargeLegs);
    assertThat(legCount()).isEqualTo(legsBefore);

    // The accounting identity, read from the database: debits equal credits.
    assertThat(imbalance(currency)).as("debits minus credits").isZero();

    // Balances come from the ledger and reflect the charge split.
    JsonNode balances =
        get("/v1/payments/ledger/balances?currency=" + currency, staffToken(), HttpStatus.OK);
    assertThat(balances.at("/data/customer_payable").asLong()).isLessThan(0);
    assertThat(balances.at("/data/expert_payable").asLong()).isGreaterThan(0);
    assertThat(balances.at("/data/platform_revenue").asLong()).isGreaterThan(0);
  }

  @Test
  @DisplayName("a refund posts reversing entries that exactly mirror the reversal")
  void refundPostsReversingEntries() {
    Scenario scenario = paidScenario();
    UUID paymentId = scenario.paymentId();
    String currency = "INR";

    long legsBefore = legCount();
    long customerBefore = signedBalance("CUSTOMER_PAYABLE", currency);
    long expertBefore = signedBalance("EXPERT_PAYABLE", currency);
    long platformBefore = signedBalance("PLATFORM_REVENUE", currency);

    String staff = staffToken();
    JsonNode refunded =
        post(
            "/v1/payments/" + paymentId + "/refunds",
            Map.of("reason", "SERVICE_DISPUTE", "amount_minor", 500, "expert_reversal_minor", 300),
            staff,
            HttpStatus.OK);
    assertThat(refunded.at("/data/status").asText()).isEqualTo("PARTIALLY_REFUNDED");

    // Exactly the reversal legs appeared: customer credit 500, expert debit 300, platform debit
    // 200.
    assertThat(legCount()).isEqualTo(legsBefore + 3);
    assertThat(signedBalance("CUSTOMER_PAYABLE", currency)).isEqualTo(customerBefore + 500);
    assertThat(signedBalance("EXPERT_PAYABLE", currency)).isEqualTo(expertBefore - 300);
    assertThat(signedBalance("PLATFORM_REVENUE", currency)).isEqualTo(platformBefore - 200);

    // The ledger is still balanced after the reversal.
    assertThat(imbalance(currency)).isZero();

    JsonNode refunds =
        get(
            "/v1/payments/" + paymentId + "/refunds",
            scenario.customer().accessToken(),
            HttpStatus.OK);
    assertThat(refunds.at("/data").size()).isEqualTo(1);
    assertThat(refunds.at("/data/0/amount_minor").asLong()).isEqualTo(500);

    // A refund larger than what was paid is refused before any leg is written.
    long legsAfterFirst = legCount();
    post(
        "/v1/payments/" + paymentId + "/refunds",
        Map.of("reason", "SERVICE_DISPUTE", "amount_minor", 10_000_000, "expert_reversal_minor", 0),
        staff,
        HttpStatus.BAD_REQUEST);
    assertThat(legCount()).as("a refused refund writes nothing").isEqualTo(legsAfterFirst);
  }

  @Test
  @DisplayName("refunds are staff-only and payments are scoped to their customer")
  void paymentAuthorization() {
    Scenario scenario = paidScenario();

    get("/v1/payments/" + scenario.paymentId(), scenario.customer().accessToken(), HttpStatus.OK);
    Registered stranger = register("IN", "en");
    JsonNode forbidden =
        get("/v1/payments/" + scenario.paymentId(), stranger.accessToken(), HttpStatus.FORBIDDEN);
    assertThat(forbidden.at("/error/code").asText()).isEqualTo("FORBIDDEN");

    // A customer cannot refund: moving money out of the platform is a governance decision.
    JsonNode refused =
        post(
            "/v1/payments/" + scenario.paymentId() + "/refunds",
            Map.of("reason", "SERVICE_DISPUTE", "amount_minor", 100, "expert_reversal_minor", 0),
            scenario.customer().accessToken(),
            HttpStatus.FORBIDDEN);
    assertThat(refused.at("/error/code").asText()).isEqualTo("FORBIDDEN");

    // Creating a payment requires its idempotency key.
    JsonNode noKey =
        post(
            "/v1/payments",
            Map.of("booking_id", scenario.bookingId().toString()),
            scenario.customer().accessToken(),
            HttpStatus.BAD_REQUEST);
    assertThat(noKey.at("/error/code").asText()).isEqualTo("VALIDATION_ERROR");
  }

  // ------------------------------------------------------------------ scenario

  private record Scenario(Registered customer, Registered expert, UUID bookingId, UUID paymentId) {}

  /**
   * Drives register → verify → publish expert → book → pay → capture over the public API.
   *
   * <p>The long way round on purpose: it exercises the same onboarding and booking paths a person
   * uses, so a regression anywhere upstream fails here too, at the layer where it would bite.
   */
  private Scenario paidScenario() {
    Registered expert = register("IN", "en");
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

    Registered reviewerAccount = register("IN", "en");
    String reviewer = devToken(List.of("COUNTRY_ADMIN"), "IN", reviewerAccount.userId());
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
        Map.of("display_name", "Payment Test Expert " + uniqueSuffix(), "preferred_language", "en"),
        expert.accessToken(),
        HttpStatus.OK);
    put(
        "/v1/experts/me/headline",
        Map.of("locale", "en", "headline", "End-to-end payment fixture", "bio", "for tests"),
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
        Map.of("pricing_model", "PER_MINUTE", "price_per_minute_minor", 2500),
        expert.accessToken(),
        HttpStatus.OK);
    post(
        "/v1/experts/me/slots",
        Map.of(
            "kind",
            "RECURRING_SLOT",
            "day_of_week",
            3,
            "start_time",
            LocalTime.of(9, 0).toString(),
            "end_time",
            LocalTime.of(13, 0).toString(),
            "timezone",
            "Asia/Kolkata"),
        expert.accessToken(),
        HttpStatus.OK);
    post("/v1/experts/me/publish", Map.of(), expert.accessToken(), HttpStatus.OK);

    // Booking.
    Registered customer = register("IN", "en");
    String categoryId = aiTechnologyCategoryId();
    Map<String, Object> bookingBody = new HashMap<>();
    bookingBody.put("expert_id", expertId.toString());
    bookingBody.put("consultation_type", "CHAT");
    bookingBody.put("pricing_model", "PER_MINUTE");
    bookingBody.put("category_id", categoryId);
    UUID bookingId =
        UUID.fromString(
            createBooking(
                    customer.accessToken(),
                    bookingBody,
                    UUID.randomUUID().toString(),
                    HttpStatus.CREATED)
                .at("/data/id")
                .asText());

    // Payment: create, then confirm through the fenced dev seam (the webhook stand-in).
    UUID paymentId;
    HttpHeaders paymentHeaders = new HttpHeaders();
    paymentHeaders.setContentType(MediaType.APPLICATION_JSON);
    paymentHeaders.setBearerAuth(customer.accessToken());
    paymentHeaders.set("Idempotency-Key", UUID.randomUUID().toString());
    ResponseEntity<JsonNode> paymentResponse =
        rest.exchange(
            "/v1/payments",
            HttpMethod.POST,
            new HttpEntity<>(Map.of("booking_id", bookingId.toString()), paymentHeaders),
            JsonNode.class);
    assertThat(paymentResponse.getStatusCode()).as("payment create").isEqualTo(HttpStatus.CREATED);
    paymentId = UUID.fromString(paymentResponse.getBody().at("/data/id").asText());

    // Confirm through the signature-verified webhook — the transport that replaced the dev seam.
    confirmViaWebhook(paymentId, HttpStatus.OK);
    return new Scenario(customer, expert, bookingId, paymentId);
  }

  // ------------------------------------------------------------------ helpers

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

  private void postCapture(UUID paymentId, String bearer, HttpStatus expected) {
    HttpHeaders headers = new HttpHeaders();
    headers.setContentType(MediaType.APPLICATION_JSON);
    headers.setBearerAuth(bearer);
    ResponseEntity<JsonNode> response =
        rest.exchange(
            "/v1/payments/" + paymentId + "/capture",
            HttpMethod.POST,
            new HttpEntity<>(Map.of(), headers),
            JsonNode.class);
    assertThat(response.getStatusCode())
        .as("capture -> %s", response.getBody())
        .isEqualTo(expected);
  }

  /** The Razorpay signature over {@code body} under the test webhook secret. */
  private String razorpaySignature(String body) {
    try {
      javax.crypto.Mac mac = javax.crypto.Mac.getInstance("HmacSHA256");
      mac.init(
          new javax.crypto.spec.SecretKeySpec(
              RAZORPAY_SECRET.getBytes(java.nio.charset.StandardCharsets.UTF_8), "HmacSHA256"));
      return java.util.HexFormat.of()
          .formatHex(mac.doFinal(body.getBytes(java.nio.charset.StandardCharsets.UTF_8)));
    } catch (java.security.GeneralSecurityException cannotHappen) {
      throw new IllegalStateException("HMAC-SHA256 unavailable", cannotHappen);
    }
  }

  private ResponseEntity<JsonNode> confirmViaWebhook(UUID paymentId, HttpStatus expected) {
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
        .as("webhook confirm -> %s", response.getBody())
        .isEqualTo(expected);
    return response;
  }

  private String staffToken() {
    Registered staffAccount = register("IN", "en");
    return devToken(List.of("ADMIN"), "IN", staffAccount.userId());
  }

  private long legCount() {
    Long count = jdbc.queryForObject("SELECT COUNT(*) FROM ledger_entries", Long.class);
    return count == null ? 0 : count;
  }

  private long legsForPayment(UUID paymentId) {
    Long count =
        jdbc.queryForObject(
            "SELECT COUNT(*) FROM ledger_entries WHERE payment_id = ?", Long.class, paymentId);
    return count == null ? 0 : count;
  }

  /** Signed balance respecting the account's normal side: liabilities credit-positive. */
  private long signedBalance(String account, String currency) {
    Long balance =
        jdbc.queryForObject(
            "SELECT COALESCE(SUM(credit_minor - debit_minor), 0) FROM ledger_entries"
                + " WHERE account_code = CAST(? AS VARCHAR(30)) AND currency = ?",
            Long.class,
            account,
            currency);
    return balance == null ? 0 : balance;
  }

  private long imbalance(String currency) {
    Long imbalance =
        jdbc.queryForObject(
            "SELECT COALESCE(SUM(debit_minor - credit_minor), 0) FROM ledger_entries WHERE currency = ?",
            Long.class,
            currency);
    return imbalance == null ? 0 : imbalance;
  }

  private static JsonNode firstWhere(JsonNode array, String field, String value) {
    for (JsonNode node : array) {
      if (value.equals(node.path(field).asText())) {
        return node;
      }
    }
    throw new AssertionError("no element with " + field + "=" + value);
  }
}
