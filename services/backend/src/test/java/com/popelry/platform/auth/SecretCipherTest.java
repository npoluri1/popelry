package com.popelry.platform.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.Base64;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

class SecretCipherTest {

  private static SecretCipher cipherWithKey(byte[] key) {
    AuthProperties properties = new AuthProperties();
    properties.getMfa().setSecretKey(Base64.getEncoder().encodeToString(key));
    return new SecretCipher(properties);
  }

  @Test
  @DisplayName("round-trips a TOTP secret")
  void roundTrips() {
    SecretCipher cipher = cipherWithKey(new byte[32]);

    String encrypted = cipher.encrypt("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");

    assertThat(encrypted).isNotEqualTo("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    assertThat(cipher.decrypt(encrypted)).isEqualTo("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
  }

  @Test
  @DisplayName("uses a fresh IV, so the same plaintext encrypts differently every time")
  void usesFreshIv() {
    SecretCipher cipher = cipherWithKey(new byte[32]);

    assertThat(cipher.encrypt("SAME")).isNotEqualTo(cipher.encrypt("SAME"));
  }

  @Test
  @DisplayName("rejects a tampered ciphertext instead of decrypting to a wrong secret")
  void rejectsTampering() {
    SecretCipher cipher = cipherWithKey(new byte[32]);
    String encrypted = cipher.encrypt("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");

    // Flip a character in the body. GCM's authentication tag is what makes this detectable; without
    // it the result would be a different secret and every code would simply be rejected.
    char[] chars = encrypted.toCharArray();
    chars[chars.length - 1] = chars[chars.length - 1] == 'A' ? 'B' : 'A';

    SecretCipher sameCipher = cipher;
    assertThatThrownBy(() -> sameCipher.decrypt(new String(chars)))
        .isInstanceOf(IllegalStateException.class);
  }

  @Test
  @DisplayName("a different key cannot read the value")
  void keySeparation() {
    SecretCipher encryptor = cipherWithKey(new byte[32]);
    SecretCipher other = cipherWithKey("a-different-32-byte-key-padded!!".getBytes());

    String encrypted = encryptor.encrypt("SECRET");

    assertThatThrownBy(() -> other.decrypt(encrypted)).isInstanceOf(IllegalStateException.class);
  }
}
