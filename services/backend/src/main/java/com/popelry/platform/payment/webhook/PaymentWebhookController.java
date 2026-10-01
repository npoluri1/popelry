package com.popelry.platform.payment.webhook;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

/**
 * The signature-verified provider webhook — the transport that replaces the dev seams.
 *
 * <p>Public by transport, private by construction: anyone may POST, nothing without a valid
 * signature is applied. The Spring Security filter chain intentionally does not require a JWT here
 * — a payment provider cannot enroll in popelry auth — so the verifier is the security boundary and
 * runs before anything is persisted or applied.
 *
 * <p>Responses speak to the provider's retry logic, not to popelry's error envelope:
 *
 * <ul>
 *   <li><b>200</b> — applied (or a redelivery of an applied event). Stop retrying.
 *   <li><b>202</b> — stored but not applied (unparseable, or no resolvable payment). Held in the
 *       dead-letter queue for operator replay; a retry would deliver the same bytes, so 202 tells
 *       the provider to stop while the operator keeps the event. An unverifiable signature is
 *       <b>not</b> 202: it returns 400 with no persisted row, because nothing that fails
 *       authentication may be stored.
 *   <li><b>400</b> — signature failed or scheme unconfigured. A forged event never becomes a row.
 *   <li><b>500</b> — an internal failure after verification. The provider's retry is the recovery;
 *       dedup makes the redelivery harmless.
 * </ul>
 */
@RestController
public class PaymentWebhookController {

  private static final Logger log = LoggerFactory.getLogger(PaymentWebhookController.class);
  private static final ObjectMapper MAPPER = new ObjectMapper();

  private final WebhookSignatureVerifier verifier;
  private final PaymentWebhookService service;

  public PaymentWebhookController(
      WebhookSignatureVerifier verifier, PaymentWebhookService service) {
    this.verifier = verifier;
    this.service = service;
  }

  /** Razorpay: {@code X-Razorpay-Signature} carries the hex HMAC of the raw body. */
  @PostMapping("/v1/webhooks/payments/razorpay")
  public ResponseEntity<Map<String, String>> razorpay(
      @RequestHeader(value = "X-Razorpay-Signature", required = false) String signature,
      @RequestBody(required = false) String rawBody) {
    return handle("razorpay", rawBody, () -> verifier.verifyRazorpay(rawBody, signature));
  }

  /**
   * Stripe: {@code Stripe-Signature} carries {@code t=<unix>,v1=<hex>} over {@code t + "." + body},
   * replay-protected by the timestamp tolerance inside the verifier.
   */
  @PostMapping("/v1/webhooks/payments/stripe")
  public ResponseEntity<Map<String, String>> stripe(
      @RequestHeader(value = "Stripe-Signature", required = false) String signature,
      @RequestBody(required = false) String rawBody) {
    return handle(
        "stripe",
        rawBody,
        () -> verifier.verifyStripe(rawBody, signature, java.time.Instant.now().getEpochSecond()));
  }

  // ------------------------------------------------------------------ shared

  private ResponseEntity<Map<String, String>> handle(
      String provider, String rawBody, Runnable verification) {
    if (rawBody == null || rawBody.isBlank()) {
      return ResponseEntity.badRequest().body(Map.of("error", "Empty webhook body"));
    }
    try {
      verification.run();
    } catch (WebhookAuthenticationException unverified) {
      // Logged, never persisted. A forged request leaves no row to launder later.
      log.warn("{} webhook rejected: {}", provider, unverified.getMessage());
      return ResponseEntity.badRequest().body(Map.of("error", "Signature verification failed"));
    }

    int status =
        service.process(provider, eventIdOf(rawBody, provider), eventTypeOf(rawBody), rawBody);
    return ResponseEntity.status(status)
        .body(Map.of("status", status == 200 ? "applied" : "held_for_review"));
  }

  /**
   * The provider's event id, for the dedup key in {@code provider_events}.
   *
   * <p>Stripe names one at the top level ({@code evt_...}); Razorpay historically does not. When
   * the payload carries no id, the SHA-256 of the verbatim body stands in: a provider retrying the
   * same event redelivers the same bytes and dedups to the original row, while a genuinely new
   * event hashes differently. Randomness is deliberately absent — it would defeat exactly the
   * redelivery dedup this key exists for.
   */
  private static String eventIdOf(String rawBody, String provider) {
    JsonNode body = parseOrNull(rawBody);
    String named =
        firstText(
            body == null ? null : body.path("id"),
            body == null ? null : body.path("event_id"),
            body == null ? null : body.at("/payload/payment/entity/id"));
    return named != null ? named : provider + "-" + sha256Hex(rawBody);
  }

  /** Stripe sends {@code type} ({@code payment_intent.succeeded}); Razorpay sends {@code event}. */
  private static String eventTypeOf(String rawBody) {
    JsonNode body = parseOrNull(rawBody);
    String type =
        firstText(
            body == null ? null : body.path("event"), body == null ? null : body.path("type"));
    return type != null ? type : "unknown";
  }

  private static JsonNode parseOrNull(String raw) {
    try {
      return MAPPER.readTree(raw);
    } catch (Exception unreadable) {
      // The service will parse again for the full tree and dead-letter there; here it only
      // affects the id, and an unparseable body still needs a stable key — the hash.
      return null;
    }
  }

  private static String firstText(JsonNode... candidates) {
    for (JsonNode candidate : candidates) {
      if (candidate != null && candidate.isTextual() && !candidate.asText().isBlank()) {
        return candidate.asText();
      }
    }
    return null;
  }

  private static String sha256Hex(String value) {
    try {
      return HexFormat.of()
          .formatHex(
              MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException cannotHappen) {
      throw new IllegalStateException("SHA-256 unavailable", cannotHappen);
    }
  }
}
