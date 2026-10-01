package com.popelry.platform.auth.api;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.popelry.platform.auth.AuthenticatedPrincipal;
import com.popelry.platform.auth.api.AuthController.SessionResponse;
import com.popelry.platform.auth.service.MfaService;
import com.popelry.platform.auth.service.SessionIssuer;
import com.popelry.platform.auth.service.WebAuthnService;
import com.popelry.platform.common.web.ApiResponse;
import com.popelry.platform.common.web.ClientIp;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Multi-factor authentication.
 *
 * <p>{@code /v1/auth/mfa/verify} is deliberately unauthenticated: at that point the only artifact
 * the caller has is the short-lived MFA token from the login response, and requiring a session
 * would make the second factor unreachable. The token is verified inside the service against a
 * decoder pinned to the MFA audience, so it cannot be used as a session token.
 */
@RestController
@RequestMapping("/v1/auth/mfa")
public class MfaController {

  private final MfaService mfa;
  private final WebAuthnService webAuthn;

  public MfaController(MfaService mfa, WebAuthnService webAuthn) {
    this.mfa = mfa;
    this.webAuthn = webAuthn;
  }

  @PostMapping("/enable")
  public ApiResponse<Map<String, Object>> enable(
      @AuthenticationPrincipal Jwt jwt, @Valid @RequestBody EnableRequest request) {
    AuthenticatedPrincipal principal = AuthenticatedPrincipal.from(jwt);
    String method = request.method().toUpperCase(Locale.ROOT);

    if ("WEBAUTHN".equals(method)) {
      WebAuthnService.CreationRequest creation =
          webAuthn.startRegistration(principal.userId(), request.credentialName());
      return ApiResponse.ok(
          Map.of("method", "WEBAUTHN", "public_key_options", creation.optionsJson()));
    }

    MfaService.TotpEnrollment enrollment = mfa.beginEnrollment(principal.userId());
    return ApiResponse.ok(
        Map.of(
            "method", "TOTP",
            "secret", enrollment.secret(),
            "otpauth_uri", enrollment.otpauthUri(),
            "digits", enrollment.digits(),
            "period_seconds", enrollment.periodSeconds()));
  }

  @PostMapping("/confirm")
  public ApiResponse<Map<String, Object>> confirm(
      @AuthenticationPrincipal Jwt jwt, @Valid @RequestBody ConfirmRequest request) {
    AuthenticatedPrincipal principal = AuthenticatedPrincipal.from(jwt);
    mfa.confirmEnrollment(principal.userId(), request.code());
    return ApiResponse.ok(Map.of("mfa_enabled", true, "method", "TOTP"));
  }

  @PostMapping("/verify")
  public ApiResponse<SessionResponse> verify(
      @Valid @RequestBody VerifyRequest request,
      @RequestHeader(value = "User-Agent", required = false) String userAgent,
      @ClientIp String ipAddress) {
    SessionIssuer.IssuedSession session =
        mfa.verifyStepUp(request.mfaToken(), request.code(), userAgent, ipAddress);
    return ApiResponse.ok(SessionResponse.of(session));
  }

  @PostMapping("/webauthn/register/start")
  public ApiResponse<Map<String, Object>> webauthnRegisterStart(
      @AuthenticationPrincipal Jwt jwt,
      @RequestBody(required = false) WebAuthnNameRequest request) {
    AuthenticatedPrincipal principal = AuthenticatedPrincipal.from(jwt);
    WebAuthnService.CreationRequest creation =
        webAuthn.startRegistration(principal.userId(), request == null ? null : request.name());
    return ApiResponse.ok(Map.of("public_key_options", creation.optionsJson()));
  }

  @PostMapping("/webauthn/register/finish")
  public ResponseEntity<Void> webauthnRegisterFinish(
      @AuthenticationPrincipal Jwt jwt, @Valid @RequestBody WebAuthnFinishRequest request) {
    AuthenticatedPrincipal principal = AuthenticatedPrincipal.from(jwt);
    webAuthn.finishRegistration(principal.userId(), request.response(), request.name());
    return ResponseEntity.noContent().build();
  }

  @PostMapping("/webauthn/assert/start")
  public ApiResponse<Map<String, Object>> webauthnAssertStart(
      @Valid @RequestBody AssertStartRequest request) {
    WebAuthnService.AssertionRequestOptions options = webAuthn.startAssertion(request.mfaToken());
    return ApiResponse.ok(Map.of("public_key_options", options.optionsJson()));
  }

  @PostMapping("/webauthn/assert/finish")
  public ApiResponse<SessionResponse> webauthnAssertFinish(
      @Valid @RequestBody AssertFinishRequest request,
      @RequestHeader(value = "User-Agent", required = false) String userAgent,
      @ClientIp String ipAddress) {
    SessionIssuer.IssuedSession session =
        webAuthn.finishAssertion(request.mfaToken(), request.response(), userAgent, ipAddress);
    return ApiResponse.ok(SessionResponse.of(session));
  }

  @GetMapping("/credentials")
  public ApiResponse<List<String>> credentials(@AuthenticationPrincipal Jwt jwt) {
    AuthenticatedPrincipal principal = AuthenticatedPrincipal.from(jwt);
    return ApiResponse.ok(webAuthn.registeredCredentialIds(principal.userId()));
  }

  public record EnableRequest(
      @JsonProperty("method") @NotBlank String method,
      @JsonProperty("credential_name") String credentialName) {}

  public record ConfirmRequest(@JsonProperty("code") @NotBlank String code) {}

  public record VerifyRequest(
      @JsonProperty("mfa_token") @NotBlank String mfaToken,
      @JsonProperty("code") @NotBlank String code) {}

  public record WebAuthnNameRequest(@JsonProperty("name") String name) {}

  public record WebAuthnFinishRequest(
      @JsonProperty("response") @NotBlank String response, @JsonProperty("name") String name) {}

  public record AssertStartRequest(@JsonProperty("mfa_token") @NotBlank String mfaToken) {}

  public record AssertFinishRequest(
      @JsonProperty("mfa_token") @NotBlank String mfaToken,
      @JsonProperty("response") @NotBlank String response) {}
}
