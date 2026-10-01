package com.popelry.platform.auth.service;

import java.nio.ByteBuffer;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.Locale;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/**
 * RFC 6238 TOTP over RFC 4226 HOTP, implemented directly.
 *
 * <p>Not a dependency because it is forty lines of HMAC and dynamic truncation, and the alternative
 * was adding a general-purpose crypto library to an authentication path for one function. The test
 * vectors in {@code TotpGeneratorTest} are the RFC's own, which is the whole reason implementing it
 * is defensible: deterministic output is checkable against the specification.
 *
 * <p>SHA-1 is required here, not a lapse. RFC 6238's default and what every authenticator app
 * assumes is HMAC-SHA1; the security comes from the shared secret and the 30-second window, not
 * from the hash's collision resistance.
 */
public final class TotpGenerator {

  private static final String ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  private static final SecureRandom RANDOM = new SecureRandom();

  private TotpGenerator() {}

  /** A 160-bit secret, which is the size RFC 4226 §4 recommends for HMAC-SHA1. */
  public static String generateSecret() {
    byte[] bytes = new byte[20];
    RANDOM.nextBytes(bytes);
    return base32Encode(bytes);
  }

  public static long stepAt(Instant instant, int periodSeconds) {
    return instant.getEpochSecond() / periodSeconds;
  }

  /** The code for one specific time step. Deterministic, which is what makes it testable. */
  public static String codeForStep(byte[] secret, long step, int digits) {
    byte[] counter = ByteBuffer.allocate(8).putLong(step).array();

    byte[] hash;
    try {
      Mac mac = Mac.getInstance("HmacSHA1");
      mac.init(new SecretKeySpec(secret, "HmacSHA1"));
      hash = mac.doFinal(counter);
    } catch (GeneralSecurityException e) {
      throw new IllegalStateException("HmacSHA1 is unavailable in this JVM", e);
    }

    // Dynamic truncation, RFC 4226 §5.3.
    int offset = hash[hash.length - 1] & 0x0F;
    int binary =
        ((hash[offset] & 0x7F) << 24)
            | ((hash[offset + 1] & 0xFF) << 16)
            | ((hash[offset + 2] & 0xFF) << 8)
            | (hash[offset + 3] & 0xFF);

    int modulo = (int) Math.pow(10, digits);
    return String.format(Locale.ROOT, "%0" + digits + "d", binary % modulo);
  }

  /**
   * Verifies a code, allowing {@code windowSteps} of drift either side of now.
   *
   * <p>One step each way is standard: it absorbs clock skew and an authenticator that computes on
   * the boundary, and it doubles a brute-force window from 1-in-a-million to 3-in-a-million, which
   * is why it is not larger.
   *
   * @return the time step that matched, or -1
   */
  public static long matchingStep(
      byte[] secret, String code, Instant now, int periodSeconds, int digits, int windowSteps) {
    if (code == null || code.isBlank()) {
      return -1;
    }
    long current = stepAt(now, periodSeconds);
    for (long candidate = current - windowSteps; candidate <= current + windowSteps; candidate++) {
      if (codeForStep(secret, candidate, digits).equals(code)) {
        return candidate;
      }
    }
    return -1;
  }

  // ------------------------------------------------------------- base32

  public static String base32Encode(byte[] data) {
    StringBuilder out = new StringBuilder();
    int buffer = 0;
    int bitsLeft = 0;
    for (byte b : data) {
      buffer = (buffer << 8) | (b & 0xFF);
      bitsLeft += 8;
      while (bitsLeft >= 5) {
        out.append(ALPHABET.charAt((buffer >> (bitsLeft - 5)) & 0x1F));
        bitsLeft -= 5;
      }
    }
    if (bitsLeft > 0) {
      out.append(ALPHABET.charAt((buffer << (5 - bitsLeft)) & 0x1F));
    }
    return out.toString();
  }

  public static byte[] base32Decode(String encoded) {
    String normalized = encoded.trim().replace("=", "").toUpperCase(Locale.ROOT);
    int buffer = 0;
    int bitsLeft = 0;
    java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
    for (char c : normalized.toCharArray()) {
      int value = ALPHABET.indexOf(c);
      if (value < 0) {
        throw new IllegalArgumentException("Not a base32 string");
      }
      buffer = (buffer << 5) | value;
      bitsLeft += 5;
      if (bitsLeft >= 8) {
        out.write((buffer >> (bitsLeft - 8)) & 0xFF);
        bitsLeft -= 8;
      }
    }
    return out.toByteArray();
  }
}
