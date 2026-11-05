package com.popelry.platform.wallet;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.popelry.platform.support.ApiTestSupport;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

/**
 * Wallet — signup credit, top-up idempotency, and the balance invariants.
 *
 * <p>The assertions that matter are about repetition: a replayed top-up must not double-credit
 * (that is the money-path rule), a below-minimum or missing-reference top-up must be refused with a
 * stable code, and the signup credit must land exactly once no matter how often the balance is
 * read.
 */
class WalletFlowTest extends ApiTestSupport {

  @Test
  @DisplayName("first read creates the wallet with signup credit, and only once")
  void signupCreditGrantedOnce() {
    Registered customer = register("IN", "en");

    JsonNode first = get("/v1/wallet", customer.accessToken(), HttpStatus.OK);
    assertThat(first.at("/data/currency").asText()).isEqualTo("INR");
    assertThat(first.at("/data/balance_minor").asLong()).isEqualTo(15_000L);

    // Reading again does not re-grant.
    JsonNode second = get("/v1/wallet", customer.accessToken(), HttpStatus.OK);
    assertThat(second.at("/data/balance_minor").asLong()).isEqualTo(15_000L);
  }

  @Test
  @DisplayName("a Singapore session gets an SGD wallet with its own credit")
  void singaporeCurrency() {
    Registered customer = register("SG", "en");
    JsonNode wallet = get("/v1/wallet", customer.accessToken(), HttpStatus.OK);
    assertThat(wallet.at("/data/currency").asText()).isEqualTo("SGD");
    assertThat(wallet.at("/data/balance_minor").asLong()).isEqualTo(3_000L);
  }

  @Test
  @DisplayName("a replayed top-up reference credits exactly once")
  void topupIsIdempotent() {
    Registered customer = register("IN", "en");
    String reference = "ref-" + uniqueSuffix();

    JsonNode first =
        post(
            "/v1/wallet/topup",
            Map.of("amount_minor", 10_000, "client_reference", reference),
            customer.accessToken(),
            HttpStatus.OK);
    assertThat(first.at("/data/balance_minor").asLong()).isEqualTo(25_000L);

    JsonNode replay =
        post(
            "/v1/wallet/topup",
            Map.of("amount_minor", 10_000, "client_reference", reference),
            customer.accessToken(),
            HttpStatus.OK);
    assertThat(replay.at("/data/balance_minor").asLong())
        .as("a replayed reference must not double-credit")
        .isEqualTo(25_000L);

    JsonNode transactions = get("/v1/wallet/transactions", customer.accessToken(), HttpStatus.OK);
    long topups =
        transactions.at("/data").findValues("type").stream()
            .filter(node -> node.asText().equals("TOPUP"))
            .count();
    assertThat(topups).isEqualTo(1);
  }

  @Test
  @DisplayName("a distinct reference credits again and the log runs in order")
  void distinctReferenceCredits() {
    Registered customer = register("IN", "en");

    post(
        "/v1/wallet/topup",
        Map.of("amount_minor", 500, "client_reference", "ref-" + uniqueSuffix()),
        customer.accessToken(),
        HttpStatus.OK);
    JsonNode after =
        post(
            "/v1/wallet/topup",
            Map.of("amount_minor", 700, "client_reference", "ref-" + uniqueSuffix()),
            customer.accessToken(),
            HttpStatus.OK);
    assertThat(after.at("/data/balance_minor").asLong()).isEqualTo(16_200L);

    JsonNode transactions =
        get("/v1/wallet/transactions?limit=10", customer.accessToken(), HttpStatus.OK);
    assertThat(transactions.at("/data").isArray()).isTrue();
    assertThat(transactions.at("/data").size()).isEqualTo(3);
    // Most recent first: the last top-up heads the list.
    assertThat(transactions.at("/data/0/type").asText()).isEqualTo("TOPUP");
    assertThat(transactions.at("/data/0/balance_after_minor").asLong()).isEqualTo(16_200L);
  }

  @Test
  @DisplayName("top-up bounds and reference are enforced with stable codes")
  void topupValidation() {
    Registered customer = register("IN", "en");

    JsonNode tooSmall =
        post(
            "/v1/wallet/topup",
            Map.of("amount_minor", 1, "client_reference", "ref-" + uniqueSuffix()),
            customer.accessToken(),
            HttpStatus.BAD_REQUEST);
    assertThat(tooSmall.at("/error/code").asText()).isEqualTo("VALIDATION_ERROR");

    JsonNode tooLarge =
        post(
            "/v1/wallet/topup",
            Map.of("amount_minor", 2_000_000, "client_reference", "ref-" + uniqueSuffix()),
            customer.accessToken(),
            HttpStatus.BAD_REQUEST);
    assertThat(tooLarge.at("/error/code").asText()).isEqualTo("VALIDATION_ERROR");

    JsonNode noReference =
        post(
            "/v1/wallet/topup",
            Map.of("amount_minor", 1_000),
            customer.accessToken(),
            HttpStatus.BAD_REQUEST);
    assertThat(noReference.at("/error/code").asText()).isEqualTo("VALIDATION_ERROR");

    JsonNode shortReference =
        post(
            "/v1/wallet/topup",
            Map.of("amount_minor", 1_000, "client_reference", "abc"),
            customer.accessToken(),
            HttpStatus.BAD_REQUEST);
    assertThat(shortReference.at("/error/code").asText()).isEqualTo("VALIDATION_ERROR");
  }

  @Test
  @DisplayName("the wallet requires a session, and one customer cannot read another's")
  void requiresAuthenticationAndIsolation() {
    Registered owner = register("IN", "en");
    Registered other = register("IN", "en");

    get("/v1/wallet", null, HttpStatus.UNAUTHORIZED);

    // Each wallet is its own row: the other customer's credit is untouched by this one's top-up.
    post(
        "/v1/wallet/topup",
        Map.of("amount_minor", 1_000, "client_reference", "ref-" + uniqueSuffix()),
        owner.accessToken(),
        HttpStatus.OK);
    JsonNode otherWallet = get("/v1/wallet", other.accessToken(), HttpStatus.OK);
    assertThat(otherWallet.at("/data/balance_minor").asLong()).isEqualTo(15_000L);
  }
}
