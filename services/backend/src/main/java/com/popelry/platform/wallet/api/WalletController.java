package com.popelry.platform.wallet.api;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.popelry.platform.auth.AuthenticatedPrincipal;
import com.popelry.platform.common.web.ApiResponse;
import com.popelry.platform.wallet.service.WalletService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.util.List;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Wallet endpoints — balance, top-up, transaction history.
 *
 * <p>Authenticated only; no admin surface in this controller. The subject always comes from the
 * verified JWT (there is no {@code user_id} parameter to forge), and the country that decides the
 * currency is the token's own claim.
 */
@RestController
@RequestMapping("/v1/wallet")
public class WalletController {

  private final WalletService wallet;

  public WalletController(WalletService wallet) {
    this.wallet = wallet;
  }

  @GetMapping
  public ApiResponse<WalletService.WalletView> balance(@AuthenticationPrincipal Jwt jwt) {
    AuthenticatedPrincipal principal = AuthenticatedPrincipal.from(jwt);
    return ApiResponse.ok(wallet.balance(principal.userId(), principal.countryCode()));
  }

  @PostMapping("/topup")
  public ApiResponse<WalletService.WalletView> topup(
      @AuthenticationPrincipal Jwt jwt, @Valid @RequestBody TopupRequest request) {
    AuthenticatedPrincipal principal = AuthenticatedPrincipal.from(jwt);
    return ApiResponse.ok(
        wallet.topup(
            principal.userId(),
            principal.countryCode(),
            request.amountMinor(),
            request.clientReference()));
  }

  @GetMapping("/transactions")
  public ApiResponse<List<WalletService.TransactionView>> transactions(
      @AuthenticationPrincipal Jwt jwt,
      @RequestParam(name = "limit", required = false) Integer limit) {
    AuthenticatedPrincipal principal = AuthenticatedPrincipal.from(jwt);
    return ApiResponse.ok(wallet.transactions(principal.userId(), limit));
  }

  /**
   * {@code client_reference} is required, not optional: it is the idempotency key that makes a
   * retried top-up safe. A client generates one per user intent (a UUID is fine) and reuses it on
   * retry.
   */
  public record TopupRequest(
      @JsonProperty("amount_minor") @NotNull Long amountMinor,
      @JsonProperty("client_reference") @NotBlank String clientReference) {}
}
