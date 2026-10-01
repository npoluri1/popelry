package com.popelry.platform.auth;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * Encrypts secrets we must be able to read back — currently the TOTP shared secret, which cannot be
 * hashed because verifying a code requires the original.
 *
 * <p>AES-GCM with a random 96-bit IV per encryption and the IV stored alongside the ciphertext. GCM
 * is authenticated, so a modified ciphertext fails to decrypt rather than yielding a wrong secret,
 * which matters because a wrong TOTP secret produces "the code is always rejected" and no error.
 *
 * <p>The key comes from configuration (Secrets Manager in a deployed environment). A blank key
 * produces a process-local random key and a warning: it keeps local development working and makes
 * every stored credential unreadable after a restart, which is the correct behaviour to notice
 * early rather than in production.
 */
@Component
public class SecretCipher {

  private static final Logger log = LoggerFactory.getLogger(SecretCipher.class);
  private static final String TRANSFORMATION = "AES/GCM/NoPadding";
  private static final int IV_BYTES = 12;
  private static final int TAG_BITS = 128;

  private final SecretKeySpec key;

  public SecretCipher(AuthProperties properties) {
    this.key = resolveKey(properties.getMfa());
  }

  /**
   * @return base64(iv || ciphertext)
   */
  public String encrypt(String plaintext) {
    try {
      byte[] iv = new byte[IV_BYTES];
      new SecureRandom().nextBytes(iv);

      Cipher cipher = Cipher.getInstance(TRANSFORMATION);
      cipher.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, iv));
      byte[] ciphertext = cipher.doFinal(plaintext.getBytes(StandardCharsets.UTF_8));

      byte[] combined = new byte[iv.length + ciphertext.length];
      System.arraycopy(iv, 0, combined, 0, iv.length);
      System.arraycopy(ciphertext, 0, combined, iv.length, ciphertext.length);
      return Base64.getEncoder().encodeToString(combined);
    } catch (GeneralSecurityException e) {
      throw new IllegalStateException("Could not encrypt the secret", e);
    }
  }

  /**
   * @throws IllegalStateException when the value was not produced by this key
   */
  public String decrypt(String encoded) {
    try {
      byte[] combined = Base64.getDecoder().decode(encoded);
      if (combined.length <= IV_BYTES) {
        throw new IllegalStateException("Encrypted value is too short to contain an IV");
      }
      byte[] iv = new byte[IV_BYTES];
      System.arraycopy(combined, 0, iv, 0, IV_BYTES);

      Cipher cipher = Cipher.getInstance(TRANSFORMATION);
      cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, iv));
      byte[] plaintext = cipher.doFinal(combined, IV_BYTES, combined.length - IV_BYTES);
      return new String(plaintext, StandardCharsets.UTF_8);
    } catch (GeneralSecurityException e) {
      throw new IllegalStateException(
          "Could not decrypt the secret — the key does not match the one used to encrypt it", e);
    }
  }

  private static SecretKeySpec resolveKey(AuthProperties.Mfa config) {
    String configured = config.getSecretKey();
    if (configured != null && !configured.isBlank()) {
      byte[] decoded;
      try {
        decoded = Base64.getDecoder().decode(configured.trim());
      } catch (IllegalArgumentException e) {
        throw new IllegalStateException("popelry.auth.mfa.secret-key is not valid base64", e);
      }
      // Accept a passphrase-shaped value by deriving a 32-byte key from it, but be explicit that a
      // proper base64 AES key is what belongs in Secrets Manager.
      if (decoded.length != 16 && decoded.length != 24 && decoded.length != 32) {
        log.warn(
            "popelry.auth.mfa.secret-key decoded to {} bytes, not a valid AES key length; "
                + "deriving a 32-byte key from it. Supply a base64-encoded 32-byte key in any "
                + "deployed environment.",
            decoded.length);
        decoded = sha256(decoded);
      }
      return new SecretKeySpec(decoded, "AES");
    }

    if (config.isFailOnMissingSecretKey()) {
      throw new IllegalStateException(
          "popelry.auth.mfa.secret-key is required and popelry.auth.mfa.fail-on-missing-secret-key "
              + "is set. Stored TOTP secrets are unreadable without it.");
    }
    log.warn(
        "No popelry.auth.mfa.secret-key configured; generated an ephemeral AES key. Stored TOTP "
            + "secrets will not survive a restart. This is expected locally and is an outage "
            + "anywhere else.");
    return new SecretKeySpec(
        sha256(TokenCodec.randomToken().getBytes(StandardCharsets.UTF_8)), "AES");
  }

  private static byte[] sha256(byte[] input) {
    try {
      return MessageDigest.getInstance("SHA-256").digest(input);
    } catch (GeneralSecurityException e) {
      throw new IllegalStateException("SHA-256 is unavailable in this JVM", e);
    }
  }
}
