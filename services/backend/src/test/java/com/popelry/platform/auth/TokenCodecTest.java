package com.popelry.platform.auth;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

class TokenCodecTest {

  @Test
  @DisplayName("sha256 matches the known vector for 'abc'")
  void sha256MatchesKnownVector() {
    assertThat(TokenCodec.sha256Hex("abc"))
        .isEqualTo("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  }

  @Test
  @DisplayName("the HMAC depends on the key, so a leaked row does not reveal the code")
  void hmacIsKeyed() {
    byte[] pepper = "pepper-a".getBytes(StandardCharsets.UTF_8);
    byte[] other = "pepper-b".getBytes(StandardCharsets.UTF_8);

    String withPepper = TokenCodec.hmacSha256Hex(pepper, "IN|+919999999999|LOGIN|123456");
    String withOther = TokenCodec.hmacSha256Hex(other, "IN|+919999999999|LOGIN|123456");

    assertThat(withPepper).hasSize(64).isNotEqualTo(withOther);
    // Deterministic, or verification could not work.
    assertThat(TokenCodec.hmacSha256Hex(pepper, "IN|+919999999999|LOGIN|123456"))
        .isEqualTo(withPepper);
  }

  @Test
  @DisplayName("constant-time comparison still answers correctly")
  void constantTimeComparison() {
    assertThat(TokenCodec.constantTimeEquals("same", "same")).isTrue();
    assertThat(TokenCodec.constantTimeEquals("same", "differ")).isFalse();
    assertThat(TokenCodec.constantTimeEquals(null, "x")).isFalse();
    assertThat(TokenCodec.constantTimeEquals("x", null)).isFalse();
  }

  @Test
  @DisplayName("random tokens are 256 bits and unique")
  void randomTokensAreUnique() {
    String first = TokenCodec.randomToken();
    String second = TokenCodec.randomToken();

    assertThat(first).isNotEqualTo(second);
    // base64url of 32 bytes with padding stripped.
    assertThat(first).hasSize(43);
    assertThat(first).matches("[A-Za-z0-9_-]+");
  }
}
