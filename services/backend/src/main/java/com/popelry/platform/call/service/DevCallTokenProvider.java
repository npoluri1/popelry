package com.popelry.platform.call.service;

import com.popelry.platform.call.config.CallProperties;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Optional;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

/**
 * The local call-token adapter — Stage 7, item C4.
 *
 * <p>Tokens are {@code base64url(claims).base64url(HMAC-SHA256)}. The signature covers the claims,
 * so a client cannot extend its own expiry or change the room it may join. This is not a media
 * provider's token — there is none to join — but it is a real signed, expiring credential, which is
 * what the service and its tests need before a vendor is chosen.
 *
 * <p>The secret is blank by default and a throwaway is generated per process, with a warning. That
 * is the correct local behaviour: no shared default that two environments could silently agree on,
 * and an obvious log line when it happens.
 */
@Service
@ConditionalOnProperty(name = "popelry.calls.provider", havingValue = "dev", matchIfMissing = true)
public class DevCallTokenProvider implements CallTokenProvider {

  private static final Logger log = LoggerFactory.getLogger(DevCallTokenProvider.class);
  private static final String HMAC_ALGORITHM = "HmacSHA256";
  private static final Base64.Encoder ENCODER = Base64.getUrlEncoder().withoutPadding();
  private static final Base64.Decoder DECODER = Base64.getUrlDecoder();

  private final byte[] secret;

  public DevCallTokenProvider(CallProperties properties) {
    String configured = properties.getSigningSecret();
    if (configured == null || configured.isBlank()) {
      byte[] generated = new byte[32];
      new SecureRandom().nextBytes(generated);
      this.secret = generated;
      log.warn(
          "popelry.calls.signing-secret is blank — generated a throwaway call-token key for this"
              + " process. Supply a shared secret in every deployed environment.");
    } else {
      this.secret = configured.getBytes(StandardCharsets.UTF_8);
    }
  }

  @Override
  public String provider() {
    return "dev";
  }

  @Override
  public MintedToken mint(CallTokenRequest request) {
    Instant expiresAt = Instant.now().plus(request.ttl());
    String claims =
        String.join(
            ".",
            request.callId().toString(),
            request.userId().toString(),
            encode(request.roomName()),
            encode(request.role() == null ? "" : request.role()),
            String.valueOf(expiresAt.getEpochSecond()));
    String token =
        ENCODER.encodeToString(claims.getBytes(StandardCharsets.UTF_8)) + "." + sign(claims);
    return new MintedToken(token, expiresAt);
  }

  @Override
  public Optional<CallTokenClaims> validate(String token) {
    if (token == null || token.isBlank()) {
      return Optional.empty();
    }
    int separator = token.lastIndexOf('.');
    if (separator <= 0 || separator == token.length() - 1) {
      return Optional.empty();
    }
    String claims;
    try {
      claims = new String(DECODER.decode(token.substring(0, separator)), StandardCharsets.UTF_8);
    } catch (IllegalArgumentException notBase64) {
      return Optional.empty();
    }
    if (!constantTimeEquals(sign(claims), token.substring(separator + 1))) {
      return Optional.empty();
    }
    String[] parts = claims.split("\\.");
    if (parts.length != 5) {
      return Optional.empty();
    }
    try {
      Instant expiresAt = Instant.ofEpochSecond(Long.parseLong(parts[4]));
      if (expiresAt.isBefore(Instant.now())) {
        return Optional.empty();
      }
      return Optional.of(
          new CallTokenClaims(
              java.util.UUID.fromString(parts[0]),
              java.util.UUID.fromString(parts[1]),
              decode(parts[2]),
              decode(parts[3]),
              expiresAt));
    } catch (RuntimeException malformed) {
      return Optional.empty();
    }
  }

  /** SHA-256 hex, the only form of a call token that is ever persisted. */
  public static String hash(String token) {
    try {
      return HexFormat.of()
          .formatHex(
              MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8)));
    } catch (GeneralSecurityException cannotHappen) {
      throw new IllegalStateException("SHA-256 unavailable", cannotHappen);
    }
  }

  private String sign(String claims) {
    try {
      Mac mac = Mac.getInstance(HMAC_ALGORITHM);
      mac.init(new SecretKeySpec(secret, HMAC_ALGORITHM));
      return ENCODER.encodeToString(mac.doFinal(claims.getBytes(StandardCharsets.UTF_8)));
    } catch (GeneralSecurityException cannotHappen) {
      throw new IllegalStateException(HMAC_ALGORITHM + " unavailable", cannotHappen);
    }
  }

  private static String encode(String value) {
    return ENCODER.encodeToString(value.getBytes(StandardCharsets.UTF_8));
  }

  private static String decode(String value) {
    return new String(DECODER.decode(value), StandardCharsets.UTF_8);
  }

  private static boolean constantTimeEquals(String expected, String actual) {
    return MessageDigest.isEqual(
        expected.getBytes(StandardCharsets.UTF_8), actual.getBytes(StandardCharsets.UTF_8));
  }
}
