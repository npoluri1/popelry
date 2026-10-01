package com.popelry.platform.expert;

import static org.assertj.core.api.Assertions.assertThat;

import com.popelry.platform.expert.repository.ExpertRepository;
import com.popelry.platform.expert.service.TrustScoreService;
import java.util.List;
import java.util.UUID;
import java.util.function.Consumer;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * The trust score's arithmetic.
 *
 * <p>Worth testing without a database because its failure mode is not an exception. A scoring
 * function that drifts — a weight that stops summing to one, a curve that lets one five-star review
 * outrank a hundred jobs — degrades ranking slowly and is noticed weeks later, if at all. These
 * assertions pin the properties that matter rather than the exact numbers.
 */
class TrustScoreServiceTest {

  private static final UUID EXPERT_ID = UUID.randomUUID();

  @Test
  @DisplayName("weights sum to one, so a perfect expert scores 100 and an empty one scores 0")
  void boundsAreExact() {
    List<TrustScoreService.Component> perfect = components(row -> {});
    assertThat(perfect).allSatisfy(c -> assertThat(c.value()).isBetween(0.0, 1.0));
    assertThat(perfect.stream().mapToDouble(TrustScoreService.Component::weight).sum())
        .isCloseTo(1.0, org.assertj.core.data.Offset.offset(1e-9));
    assertThat(total(perfect)).isCloseTo(100.0, org.assertj.core.data.Offset.offset(1e-9));

    // An unverified expert with no reviews, no response rate, no completed work and a 100%
    // cancellation rate has nothing to earn points from.
    List<TrustScoreService.Component> empty =
        components(
            row ->
                row.setVerificationStatus("UNVERIFIED")
                    .setRatingAvg(0)
                    .setRatingCount(0)
                    .setResponseRate(0)
                    .setCompletedConsultations(0)
                    .setRepeatCustomerRate(0)
                    .setCancellationRate(100));
    assertThat(total(empty)).isZero();
  }

  @Test
  @DisplayName("one five-star review does not outrank a hundred, because confidence scales it")
  void aSingleReviewCannotTopTheRanking() {
    double oneReview =
        total(
            components(
                row -> row.setRatingAvg(5.0).setRatingCount(1).setVerificationStatus("VERIFIED")));
    double manyReviews =
        total(
            components(
                row -> row.setRatingAvg(5.0).setRatingCount(10).setVerificationStatus("VERIFIED")));

    assertThat(oneReview).isLessThan(manyReviews);
    // Exactly one tenth of the rating weight is earned from one of the ten reviews.
    assertThat(manyReviews - oneReview)
        .isCloseTo(0.25 * 100 * 0.9, org.assertj.core.data.Offset.offset(1e-9));
  }

  @Test
  @DisplayName("extremes are clamped: a 150% cancellation rate cannot go negative")
  void outOfRangeInputIsClamped() {
    List<TrustScoreService.Component> clamped =
        components(
            row ->
                row.setVerificationStatus("VERIFIED")
                    .setRatingAvg(7.0)
                    .setRatingCount(50)
                    .setResponseRate(250)
                    .setRepeatCustomerRate(-20)
                    .setCancellationRate(150));

    assertThat(clamped).allSatisfy(c -> assertThat(c.value()).isBetween(0.0, 1.0));
    assertThat(total(clamped)).isBetween(0.0, 100.0);

    TrustScoreService.Component reliability =
        clamped.stream().filter(c -> c.name().equals("reliability")).findFirst().orElseThrow();
    assertThat(reliability.value()).isZero();
  }

  @Test
  @DisplayName("a verification decision moves the score, so ranking follows it")
  void verificationIsWorthItsWeight() {
    double verified = total(components(row -> row.setVerificationStatus("VERIFIED")));
    double pending = total(components(row -> row.setVerificationStatus("PENDING")));
    double unverified = total(components(row -> row.setVerificationStatus("UNVERIFIED")));

    assertThat(verified).isGreaterThan(pending).isGreaterThan(unverified);
    assertThat(verified - pending)
        .isCloseTo(0.25 * 100 * 0.5, org.assertj.core.data.Offset.offset(1e-9));
  }

  @Test
  @DisplayName("completion credit saturates, so years of work stop adding points")
  void completionCurveSaturates() {
    double two = total(components(row -> row.setCompletedConsultations(2)));
    double twenty = total(components(row -> row.setCompletedConsultations(20)));
    double twoHundred = total(components(row -> row.setCompletedConsultations(200)));

    assertThat(two).isGreaterThan(0).isLessThan(twenty);
    // Past the saturation point the component is capped at its full weight: a graph where the
    // thousandth consultation is worth as much as the second is a graph that only ranks tenure.
    assertThat(twoHundred).isCloseTo(twenty, org.assertj.core.data.Offset.offset(5.0));
  }

  // ------------------------------------------------------------------ helpers

  /** A perfect expert, with overrides applied. */
  private static List<TrustScoreService.Component> components(Consumer<RowBuilder> overrides) {
    RowBuilder builder =
        new RowBuilder()
            .setVerificationStatus("VERIFIED")
            .setRatingAvg(5.0)
            .setRatingCount(500)
            .setResponseRate(100)
            .setCompletedConsultations(20)
            .setRepeatCustomerRate(100)
            .setCancellationRate(0);
    overrides.accept(builder);
    return TrustScoreService.components(builder.build());
  }

  /**
   * The score, through the service's own scale conversion. Reusing it rather than multiplying by
   * 100 here means these assertions cannot pass while the stored value is on a different scale.
   */
  private static double total(List<TrustScoreService.Component> components) {
    return TrustScoreService.scoreOf(components);
  }

  private static double total(Consumer<RowBuilder> overrides) {
    return total(components(overrides));
  }

  /** A mutable builder so each test can state only the fields it is about. */
  private static final class RowBuilder {
    private String verificationStatus = "UNVERIFIED";
    private double ratingAvg;
    private int ratingCount;
    private double responseRate;
    private int completedConsultations;
    private double repeatCustomerRate;
    private double cancellationRate;

    RowBuilder setVerificationStatus(String value) {
      this.verificationStatus = value;
      return this;
    }

    RowBuilder setRatingAvg(double value) {
      this.ratingAvg = value;
      return this;
    }

    RowBuilder setRatingCount(int value) {
      this.ratingCount = value;
      return this;
    }

    RowBuilder setResponseRate(double value) {
      this.responseRate = value;
      return this;
    }

    RowBuilder setCompletedConsultations(int value) {
      this.completedConsultations = value;
      return this;
    }

    RowBuilder setRepeatCustomerRate(double value) {
      this.repeatCustomerRate = value;
      return this;
    }

    RowBuilder setCancellationRate(double value) {
      this.cancellationRate = value;
      return this;
    }

    ExpertRepository.ExpertRow build() {
      return new ExpertRepository.ExpertRow(
          EXPERT_ID,
          UUID.randomUUID(),
          "IN",
          null,
          5,
          verificationStatus,
          "PER_MINUTE",
          2000L,
          null,
          "INR",
          responseRate,
          completedConsultations,
          repeatCustomerRate,
          cancellationRate,
          ratingAvg,
          ratingCount,
          false,
          null,
          null,
          null,
          "ACTIVE");
    }
  }

  /** Guards against a silent reordering of the JSON breakdown's component names. */
  @Test
  @DisplayName("component names are stable, because clients render them")
  void componentNamesAreStable() {
    List<String> names =
        components(row -> {}).stream().map(TrustScoreService.Component::name).toList();
    assertThat(names)
        .containsExactly(
            "verification",
            "rating",
            "response_rate",
            "completed",
            "repeat_customers",
            "reliability");
  }
}
