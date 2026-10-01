package com.popelry.platform.payment.webhook;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Webhook signature verification — the gate in front of every capture.
 *
 * <p>Two schemes, because the two providers a Wave 1 launch realistically uses sign differently:
 *
 * <ul>
 *   <li><b>Razorpay</b> signs the raw body with {@code HMAC-SHA256} under the webhook secret and
 *       sends the hex digest in {@code X-Razorpay-Signature}. Verification is a straight
 *       constant-time compare.
 *   <li><b>Stripe</b> signs {@code "{timestamp}.{body}"} with {@code HMAC-SHA256} under the
 *       endpoint secret and sends {@code t=<unix>,v1=<hex>} in {@code Stripe-Signature}. The
 *       timestamp travels inside the signature, which is what makes replay protection verifiable: a
 *       captured request replayed past the tolerance fails the timestamp check even with a valid
 *       MAC. Tolerance is five minutes, Stripe's own default.
 * </ul>
 *
 * <p>Both compares are constant time. An early-exit equality check on a secret is a timing oracle —
 * the same reason {@code TokenCodec.constantTimeEquals} exists elsewhere in this codebase.
 *
 * <p>Secrets are configuration, never defaults: an empty secret means the scheme is unconfigured
 * and refuses, so a provider can never be enabled by forgetting to set a key. This is the same
 * fencing rule as the dev seams this controller replaces — minus the seam.
 */
@Component
public class WebhookSignatureVerifier {

  /** Stripe's own default. Generous enough for a queue, short enough to cap a replay window. */
  static final long STRIPE_TOLERANCE_SECONDS = 300;

  private final String razorpaySecret;
  private final String stripeSecret;

  public WebhookSignatureVerifier(
      @Value("${popelry.payments.webhook.razorpay-secret:}") String razorpaySecret,
      @Value("${popelry.payments.webhook.stripe-secret:}") String stripeSecret) {
    this.razorpaySecret = razorpaySecret == null ? "" : razorpaySecret;
    this.stripeSecret = stripeSecret == null ? "" : stripeSecret;
  }

  /** True when the Razorpay scheme has a secret to verify against. */
  public boolean razorpayConfigured() {
    return !razorpaySecret.isBlank();
  }

  /** True when the Stripe scheme has a secret to verify against. */
  public boolean stripeConfigured() {
    return !stripeSecret.isBlank();
  }

  /**
   * Verifies a Razorpay signature: hex HMAC-SHA256 of the raw body under the webhook secret.
   *
   * @throws WebhookAuthenticationException on any mismatch — wrong secret, tampered body, or a
   *     signature that is not hex
   */
  public void verifyRazorpay(String rawBody, String signatureHeader) {
    requireConfigured(razorpayConfigured(), "Razorpay webhook secret is not configured");
    requirePresent(signatureHeader, "Missing X-Razorpay-Signature header");

    String expected = hmacHex(razorpaySecret, rawBody);
    if (!constantTimeEquals(expected, signatureHeader.trim().toLowerCase())) {
      throw new WebhookAuthenticationException("Razorpay signature verification failed");
    }
  }

  /**
   * Verifies a Stripe signature: {@code t=<unix_seconds>,v1=<hex>} over {@code t + "." + body},
   * with the five-minute tolerance.
   *
   * @throws WebhookAuthenticationException on a malformed header, an out-of-tolerance timestamp, or
   *     a MAC mismatch
   */
  public void verifyStripe(String rawBody, String signatureHeader, long nowEpochSecond) {
    requireConfigured(stripeConfigured(), "Stripe webhook secret is not configured");
    requirePresent(signatureHeader, "Missing Stripe-Signature header");

    String timestamp = null;
    String v1 = null;
    for (String part : signatureHeader.split(",")) {
      String[] kv = part.trim().split("=", 2);
      if (kv.length != 2) {
        continue;
      }
      if ("t".equals(kv[0])) {
        timestamp = kv[1].trim();
      } else if ("v1".equals(kv[0])) {
        v1 = kv[1].trim();
      }
    }
    if (timestamp == null || v1 == null || timestamp.isEmpty() || v1.isEmpty()) {
      throw new WebhookAuthenticationException("Stripe-Signature is missing t or v1");
    }

    long sentEpochSecond;
    try {
      sentEpochSecond = Long.parseLong(timestamp);
    } catch (NumberFormatException malformed) {
      throw new WebhookAuthenticationException("Stripe-Signature timestamp is not a number");
    }
    long ageSeconds = Math.abs(nowEpochSecond - sentEpochSecond);
    if (ageSeconds > STRIPE_TOLERANCE_SECONDS) {
      // Checked before the MAC on purpose: replay is the attack the timestamp exists to stop, and
      // rejecting it early means an old capture never gets a second oracle against the secret.
      throw new WebhookAuthenticationException(
          "Stripe event timestamp outside the %d-second tolerance"
              .formatted(STRIPE_TOLERANCE_SECONDS));
    }

    String expected = hmacHex(stripeSecret, timestamp + "." + rawBody);
    if (!constantTimeEquals(expected, v1.toLowerCase())) {
      throw new WebhookAuthenticationException("Stripe signature verification failed");
    }
  }

  // ------------------------------------------------------------------ helpers

  private static void requireConfigured(boolean configured, String message) {
    if (!configured) {
      throw new WebhookAuthenticationException(message);
    }
  }

  private static void requirePresent(String value, String message) {
    if (value == null || value.isBlank()) {
      throw new WebhookAuthenticationException(message);
    }
  }

  private static String hmacHex(String secret, String payload) {
    try {
      Mac mac = Mac.getInstance("HmacSHA256");
      mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
      return hex(mac.doFinal(payload.getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException | java.security.InvalidKeyException cannotHappen) {
      // HmacSHA256 is in every JDK; a failure here is a broken JVM, not a request problem.
      throw new IllegalStateException("HMAC-SHA256 unavailable", cannotHappen);
    }
  }

  private static String hex(byte[] bytes) {
    StringBuilder out = new StringBuilder(bytes.length * 2);
    for (byte b : bytes) {
      out.append(Character.forDigit((b >> 4) & 0xF, 16)).append(Character.forDigit(b & 0xF, 16));
    }
    return out.toString();
  }

  /**
   * Length-aware constant-time comparison, over the message digest — never early-exit on the first
   * differing character. MessageDigest.isEqual already walks the whole array; this wrapper only
   * guards against a null caller.
   */
  static boolean constantTimeEquals(String expected, String provided) {
    if (expected == null || provided == null) {
      return false;
    }
    return MessageDigest.isEqual(
        expected.getBytes(StandardCharsets.UTF_8), provided.getBytes(StandardCharsets.UTF_8));
  }
}
