package com.popelry.platform.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.popelry.platform.auth.service.TotpGenerator;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * TOTP against the RFC's own vectors.
 *
 * <p>This is the reason implementing TOTP instead of pulling a library is defensible: the
 * specification ships deterministic expected outputs, so correctness is checkable rather than
 * assumed. If the dynamic truncation or the counter encoding were wrong, every other MFA test would
 * still pass — they only ever round-trip against this same code.
 */
class TotpGeneratorTest {

  /** RFC 6238 Appendix B: the ASCII secret "12345678901234567890". */
  private static final byte[] RFC_SECRET =
      "12345678901234567890".getBytes(StandardCharsets.US_ASCII);

  @Test
  @DisplayName("matches the RFC 6238 SHA-1 vectors")
  void matchesRfcVectors() {
    assertThat(TotpGenerator.codeForStep(RFC_SECRET, 59L / 30L, 8)).isEqualTo("94287082");
    assertThat(TotpGenerator.codeForStep(RFC_SECRET, 1111111109L / 30L, 8)).isEqualTo("07081804");
    assertThat(TotpGenerator.codeForStep(RFC_SECRET, 1111111111L / 30L, 8)).isEqualTo("14050471");
    assertThat(TotpGenerator.codeForStep(RFC_SECRET, 1234567890L / 30L, 8)).isEqualTo("89005924");
    assertThat(TotpGenerator.codeForStep(RFC_SECRET, 2000000000L / 30L, 8)).isEqualTo("69279037");
    assertThat(TotpGenerator.codeForStep(RFC_SECRET, 20000000000L / 30L, 8)).isEqualTo("65353130");
  }

  @Test
  @DisplayName("base32 encodes to the RFC 4648 vector and round-trips")
  void base32RoundTrips() {
    assertThat(TotpGenerator.base32Encode(RFC_SECRET))
        .isEqualTo("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    assertThat(TotpGenerator.base32Decode("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"))
        .isEqualTo(RFC_SECRET);
  }

  @Test
  @DisplayName("tolerates one step of clock drift either way, and no more")
  void toleratesOneStepOfDrift() {
    Instant now = Instant.ofEpochSecond(1200);
    long step = TotpGenerator.stepAt(now, 30);

    String oneStepBack = TotpGenerator.codeForStep(RFC_SECRET, step - 1, 6);
    String oneStepForward = TotpGenerator.codeForStep(RFC_SECRET, step + 1, 6);
    String twoStepsBack = TotpGenerator.codeForStep(RFC_SECRET, step - 2, 6);

    assertThat(TotpGenerator.matchingStep(RFC_SECRET, oneStepBack, now, 30, 6, 1))
        .isEqualTo(step - 1);
    assertThat(TotpGenerator.matchingStep(RFC_SECRET, oneStepForward, now, 30, 6, 1))
        .isEqualTo(step + 1);
    // Wider drift would triple the brute-force surface, so it is refused rather than accepted.
    assertThat(TotpGenerator.matchingStep(RFC_SECRET, twoStepsBack, now, 30, 6, 1)).isEqualTo(-1);
  }

  @Test
  @DisplayName("a random secret is 20 bytes and never repeats")
  void generatesDistinctSecrets() {
    String first = TotpGenerator.generateSecret();
    String second = TotpGenerator.generateSecret();

    assertThat(TotpGenerator.base32Decode(first)).hasSize(20);
    assertThat(first).isNotEqualTo(second);
  }

  @Test
  @DisplayName("rejects a non-base32 string instead of decoding it to garbage")
  void rejectsInvalidBase32() {
    assertThatThrownBy(() -> TotpGenerator.base32Decode("not-base32-!!"))
        .isInstanceOf(IllegalArgumentException.class);
  }
}
