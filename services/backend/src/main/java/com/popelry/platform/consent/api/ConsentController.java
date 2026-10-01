package com.popelry.platform.consent.api;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.popelry.platform.auth.AuthenticatedPrincipal;
import com.popelry.platform.common.web.ApiResponse;
import com.popelry.platform.consent.service.ConsentService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Consent endpoints — Stage 9.
 *
 * <p>Purpose-bound and versioned, per MASTER_PLAN §10. The user id always comes from the token,
 * never from the body: a consent recorded against a different user is not a consent, it is forgery
 * with extra steps.
 */
@RestController
@RequestMapping("/v1/consents")
public class ConsentController {

  private final ConsentService consents;

  public ConsentController(ConsentService consents) {
    this.consents = consents;
  }

  /** Records one consent decision. Granting and withdrawing are the same endpoint with a flag. */
  @PostMapping
  public ResponseEntity<ApiResponse<ConsentService.ConsentView>> record(
      @AuthenticationPrincipal Jwt jwt, @Valid @RequestBody ConsentRequest request) {
    AuthenticatedPrincipal principal = AuthenticatedPrincipal.from(jwt);
    ConsentService.ConsentView created =
        consents.grant(
            principal.userId(),
            request.purpose(),
            request.granted(),
            request.source(),
            principal.countryCode() == null ? "IN" : principal.countryCode());
    return ResponseEntity.status(HttpStatus.CREATED).body(ApiResponse.ok(created));
  }

  /** The latest decision per purpose, for rendering toggles. */
  @GetMapping
  public ApiResponse<List<ConsentService.ConsentView>> current(@AuthenticationPrincipal Jwt jwt) {
    return ApiResponse.ok(consents.current(AuthenticatedPrincipal.from(jwt).userId()));
  }

  public record ConsentRequest(
      @JsonProperty("purpose") @NotBlank @Size(max = 40) String purpose,
      @JsonProperty("granted") @NotNull Boolean granted,
      @JsonProperty("source") @Size(max = 20) String source) {}
}
