package com.popelry.platform.catalog.service;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * The fallback chain, without a database.
 *
 * <p>The chain is three lines of code and the single most likely thing in this module to be
 * "simplified" into something subtly wrong — dropping the English terminator, or treating {@code
 * hi-IN} and {@code hi} as different catalogues and therefore seeding every key twice. It is tested
 * separately from the lookups because the lookups are easy to test and this is not.
 */
class TranslationServiceTest {

  @Test
  @DisplayName("a requested locale is tried first, then English terminates the chain")
  void chainIsRequestedThenEnglish() {
    assertThat(TranslationService.fallbackChain("te")).containsExactly("te", "en");
    assertThat(TranslationService.fallbackChain("hi")).containsExactly("hi", "en");
  }

  @Test
  @DisplayName("English is not duplicated when it is already the requested locale")
  void englishIsNotDuplicated() {
    assertThat(TranslationService.fallbackChain("en")).containsExactly("en");
  }

  @Test
  @DisplayName("a region-qualified tag collapses to its language, and case does not matter")
  void regionAndCaseAreNormalised() {
    // `hi-IN` and `hi` are the same catalogue. Distinguishing them would mean seeding every key
    // once per region for no benefit.
    assertThat(TranslationService.fallbackChain("hi-IN")).containsExactly("hi", "en");
    assertThat(TranslationService.fallbackChain("TE")).containsExactly("te", "en");
  }

  @Test
  @DisplayName("a missing locale still resolves, because English is always tried")
  void missingLocaleFallsBackToEnglish() {
    assertThat(TranslationService.fallbackChain(null)).containsExactly("en");
    assertThat(TranslationService.fallbackChain("  ")).containsExactly("en");
  }

  @Test
  @DisplayName("an unknown key is humanised rather than shown as a dotted identifier")
  void humaniseStripsNamespaceAndTitleCases() {
    // A raw `category.ai_technology` in a browse list reads as a bug. "Ai Technology" reads as a
    // missing translation, which is recoverable information.
    assertThat(TranslationService.humanise("category.ai_technology")).isEqualTo("Ai Technology");
    assertThat(TranslationService.humanise("service.ats_keyword_review"))
        .isEqualTo("Ats Keyword Review");
    assertThat(TranslationService.humanise("llm_agents")).isEqualTo("Llm Agents");
    assertThat(TranslationService.humanise("")).isEmpty();
    assertThat(TranslationService.humanise(null)).isEmpty();
  }

  @Test
  @DisplayName("the chain is stable, so a caller can rely on its order")
  void chainIsOrderedAndImmutableInShape() {
    List<String> chain = TranslationService.fallbackChain("ta");
    assertThat(chain).isEqualTo(List.of("ta", "en"));
    assertThat(chain.get(chain.size() - 1)).isEqualTo("en");
  }
}
