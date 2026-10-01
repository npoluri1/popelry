package com.popelry.platform.auth;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Base64;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/**
 * Encoding and one-way transforms for credentials.
 *
 * <p>Separated from the services so the transforms can be tested directly and so the rule "a
 * credential is stored hashed, never in the clear" has exactly one implementation. There is
 * deliberately no {@code decrypt} here.
 */
public final class TokenCodec {

  private static final SecureRandom RANDOM = new SecureRandom();
  private static final Base64.Encoder URL_ENCODER = Base64.getUrlEncoder().withoutPadding();

  private TokenCodec() {}

  /** 256 bits of entropy, base64url. The value handed to the client, never stored as-is. */
  public static String randomToken() {
    byte[] bytes = new byte[32];
    RANDOM.nextBytes(bytes);
    return URL_ENCODER.encodeToString(bytes);
  }

  public static String randomBase64(int byteCount) {
    byte[] bytes = new byte[byteCount];
    RANDOM.nextBytes(bytes);
    return URL_ENCODER.encodeToString(bytes);
  }

  public static String sha256Hex(String value) {
    return toHex(digest().digest(value.getBytes(StandardCharsets.UTF_8)));
  }

  /**
   * Keyed hash for low-entropy secrets.
   *
   * <p>A six-digit OTP has a million possible values, so an unkeyed hash of one is reversed by
   * enumerating a million candidates. The pepper lives in configuration and never in the database,
   * which is what makes a leaked {@code otp_challenges} row useless.
   */
  public static String hmacSha256Hex(byte[] key, String value) {
    try {
      Mac mac = Mac.getInstance("HmacSHA256");
      mac.init(new SecretKeySpec(key, "HmacSHA256"));
      return toHex(mac.doFinal(value.getBytes(StandardCharsets.UTF_8)));
    } catch (java.security.InvalidKeyException e) {
      throw new IllegalStateException("The configured HMAC key is not usable", e);
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException("HmacSHA256 is unavailable in this JVM", e);
    }
  }

  /** Comparison that does not leak the matching prefix through timing. */
  public static boolean constantTimeEquals(String a, String b) {
    if (a == null || b == null) {
      return false;
    }
    return MessageDigest.isEqual(
        a.getBytes(StandardCharsets.UTF_8), b.getBytes(StandardCharsets.UTF_8));
  }

  private static MessageDigest digest() {
    try {
      return MessageDigest.getInstance("SHA-256");
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException("SHA-256 is unavailable in this JVM", e);
    }
  }

  private static String toHex(byte[] bytes) {
    StringBuilder hex = new StringBuilder(bytes.length * 2);
    for (byte b : bytes) {
      hex.append(Character.forDigit((b >> 4) & 0xF, 16));
      hex.append(Character.forDigit(b & 0xF, 16));
    }
    return hex.toString();
  }
}
