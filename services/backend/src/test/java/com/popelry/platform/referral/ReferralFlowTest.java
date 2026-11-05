package com.popelry.platform.referral;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.popelry.platform.support.ApiTestSupport;
import com.popelry.platform.wallet.service.WalletService;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

/**
 * Referral programme — item F6.
 *
 * <p>The assertions that matter are the ones an abuse attempt would trip: an account can be
 * attributed once, never to itself, and never to a code that does not exist. Each of those has its
 * own test because each is a separate way to try to take money out of the programme, and a single
 * happy-path test would keep passing if all three stopped being checked.
 *
 * <p>The reward assertions read the wallet rather than the referral row: the row saying "REWARDED"
 * and the balance saying otherwise is exactly the inconsistency this feature must not be able to
 * produce.
 */
class ReferralFlowTest extends ApiTestSupport {

  @Test
  @DisplayName("the summary issues one stable code and starts at zero")
  void summaryIssuesAStableCode() {
    Registered referrer = register("IN", "en");

    JsonNode first = get("/v1/referral", referrer.accessToken(), HttpStatus.OK);
    JsonNode second = get("/v1/referral", referrer.accessToken(), HttpStatus.OK);

    String code = first.at("/data/code").asText();
    assertThat(code).startsWith("POP").hasSizeBetween(9, 24);
    assertThat(second.at("/data/code").asText())
        .as("the same account must see the same code on every read")
        .isEqualTo(code);
    assertThat(first.at("/data/invited").asInt()).isZero();
    assertThat(first.at("/data/rewarded").asInt()).isZero();
    assertThat(first.at("/data/reward_minor").asLong()).isZero();
    assertThat(first.at("/data/currency").asText()).isEqualTo("INR");
    assertThat(first.at("/data/share_path").asText()).contains(code);
  }

  @Test
  @DisplayName("a claim credits both wallets and records the attribution")
  void claimCreditsBothParties() {
    Registered referrer = register("IN", "en");
    Registered referee = register("IN", "en");
    String code =
        get("/v1/referral", referrer.accessToken(), HttpStatus.OK).at("/data/code").asText();

    JsonNode claim =
        post("/v1/referral/claim", Map.of("code", code), referee.accessToken(), HttpStatus.OK);

    assertThat(claim.at("/data/status").asText()).isEqualTo("CLAIMED");
    assertThat(claim.at("/data/referee_reward_minor").asLong())
        .as("the invitee is paid the invitee amount, not the inviter's")
        .isEqualTo(ReferralService.REWARD_REFEREE_INR_MINOR);

    // The wallet is the source of truth for "was the reward actually paid".
    JsonNode refereeWallet = get("/v1/wallet", referee.accessToken(), HttpStatus.OK);
    assertThat(refereeWallet.at("/data/balance_minor").asLong())
        .isEqualTo(
            WalletService.SIGNUP_CREDIT_INR_MINOR + ReferralService.REWARD_REFEREE_INR_MINOR);

    JsonNode referrerWallet = get("/v1/wallet", referrer.accessToken(), HttpStatus.OK);
    assertThat(referrerWallet.at("/data/balance_minor").asLong())
        .isEqualTo(
            WalletService.SIGNUP_CREDIT_INR_MINOR + ReferralService.REWARD_REFERRER_INR_MINOR);

    JsonNode referrerSummary = get("/v1/referral", referrer.accessToken(), HttpStatus.OK);
    assertThat(referrerSummary.at("/data/invited").asInt()).isEqualTo(1);
    assertThat(referrerSummary.at("/data/rewarded").asInt()).isEqualTo(1);
    assertThat(referrerSummary.at("/data/reward_minor").asLong())
        .isEqualTo(ReferralService.REWARD_REFERRER_INR_MINOR);
  }

  @Test
  @DisplayName("an account is attributed once — a retried claim pays nothing extra")
  void repeatClaimIsIdempotent() {
    Registered first = register("IN", "en");
    Registered second = register("IN", "en");
    Registered referee = register("IN", "en");

    String firstCode =
        get("/v1/referral", first.accessToken(), HttpStatus.OK).at("/data/code").asText();
    String secondCode =
        get("/v1/referral", second.accessToken(), HttpStatus.OK).at("/data/code").asText();

    post("/v1/referral/claim", Map.of("code", firstCode), referee.accessToken(), HttpStatus.OK);
    long afterFirst =
        get("/v1/wallet", referee.accessToken(), HttpStatus.OK).at("/data/balance_minor").asLong();

    // Same claim again, and a claim against a different code: neither may credit.
    JsonNode again =
        post("/v1/referral/claim", Map.of("code", firstCode), referee.accessToken(), HttpStatus.OK);
    assertThat(again.at("/data/status").asText()).isEqualTo("ALREADY_CLAIMED");

    JsonNode other =
        post(
            "/v1/referral/claim", Map.of("code", secondCode), referee.accessToken(), HttpStatus.OK);
    assertThat(other.at("/data/status").asText()).isEqualTo("ALREADY_CLAIMED");

    assertThat(
            get("/v1/wallet", referee.accessToken(), HttpStatus.OK)
                .at("/data/balance_minor")
                .asLong())
        .as("a replayed claim must not pay twice")
        .isEqualTo(afterFirst);
    assertThat(get("/v1/referral", second.accessToken(), HttpStatus.OK).at("/data/invited").asInt())
        .as("the second referrer gets no credit for a referee already attributed elsewhere")
        .isZero();
  }

  @Test
  @DisplayName("you cannot refer yourself")
  void selfReferralIsRefused() {
    Registered account = register("IN", "en");
    String ownCode =
        get("/v1/referral", account.accessToken(), HttpStatus.OK).at("/data/code").asText();
    long before =
        get("/v1/wallet", account.accessToken(), HttpStatus.OK).at("/data/balance_minor").asLong();

    JsonNode refused =
        post(
            "/v1/referral/claim",
            Map.of("code", ownCode),
            account.accessToken(),
            HttpStatus.FORBIDDEN);

    assertThat(refused.at("/error/code").asText()).isEqualTo("FORBIDDEN");
    assertThat(
            get("/v1/wallet", account.accessToken(), HttpStatus.OK)
                .at("/data/balance_minor")
                .asLong())
        .as("a refused self-referral must leave the balance alone")
        .isEqualTo(before);
    assertThat(
            get("/v1/referral", account.accessToken(), HttpStatus.OK).at("/data/invited").asInt())
        .isZero();
  }

  @Test
  @DisplayName("an unknown code is refused rather than quietly accepted")
  void unknownCodeIsRefused() {
    Registered referee = register("IN", "en");
    long before =
        get("/v1/wallet", referee.accessToken(), HttpStatus.OK).at("/data/balance_minor").asLong();

    JsonNode refused =
        post(
            "/v1/referral/claim",
            Map.of("code", "POPNOTREAL00"),
            referee.accessToken(),
            HttpStatus.BAD_REQUEST);

    assertThat(refused.at("/error/code").asText()).isEqualTo("VALIDATION_ERROR");
    assertThat(
            get("/v1/wallet", referee.accessToken(), HttpStatus.OK)
                .at("/data/balance_minor")
                .asLong())
        .isEqualTo(before);
    assertThat(
            get("/v1/referral", referee.accessToken(), HttpStatus.OK).at("/data/invited").asInt())
        .as("an unrecognised claim must not make the caller a referrer")
        .isZero();
  }

  @Test
  @DisplayName("Singapore rewards are paid in SGD")
  void singaporeRewardsUseSgd() {
    Registered referrer = register("SG", "en");
    Registered referee = register("SG", "en");
    String code =
        get("/v1/referral", referrer.accessToken(), HttpStatus.OK).at("/data/code").asText();

    JsonNode claim =
        post("/v1/referral/claim", Map.of("code", code), referee.accessToken(), HttpStatus.OK);

    assertThat(claim.at("/data/currency").asText()).isEqualTo("SGD");
    assertThat(claim.at("/data/referee_reward_minor").asLong())
        .isEqualTo(ReferralService.REWARD_REFEREE_SGD_MINOR);
    assertThat(
            get("/v1/wallet", referrer.accessToken(), HttpStatus.OK).at("/data/currency").asText())
        .isEqualTo("SGD");
    assertThat(
            get("/v1/wallet", referrer.accessToken(), HttpStatus.OK)
                .at("/data/balance_minor")
                .asLong())
        .isEqualTo(3_000L + ReferralService.REWARD_REFERRER_SGD_MINOR);
  }

  @Test
  @DisplayName("the payout is recorded as a REFERRAL_REWARD row, not a silent balance change")
  void rewardIsRecordedAsATransaction() {
    Registered referrer = register("IN", "en");
    Registered referee = register("IN", "en");
    String code =
        get("/v1/referral", referrer.accessToken(), HttpStatus.OK).at("/data/code").asText();
    post("/v1/referral/claim", Map.of("code", code), referee.accessToken(), HttpStatus.OK);

    JsonNode transactions = get("/v1/wallet/transactions", referrer.accessToken(), HttpStatus.OK);
    boolean recorded = false;
    for (JsonNode row : transactions.at("/data")) {
      if ("REFERRAL_REWARD".equals(row.at("/type").asText())) {
        recorded = true;
        assertThat(row.at("/amount_minor").asLong())
            .isEqualTo(ReferralService.REWARD_REFERRER_INR_MINOR);
        assertThat(row.at("/description").asText()).contains(code);
      }
    }
    assertThat(recorded).as("a customer must be able to see where a credit came from").isTrue();
  }
}
