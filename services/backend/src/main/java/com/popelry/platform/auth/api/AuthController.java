package com.popelry.platform.auth.api;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.popelry.platform.auth.AuthenticatedPrincipal;
import com.popelry.platform.auth.repository.SessionRepository;
import com.popelry.platform.auth.service.AuthenticationService;
import com.popelry.platform.auth.service.OtpService;
import com.popelry.platform.auth.service.RefreshTokenService;
import com.popelry.platform.auth.service.RegistrationService;
import com.popelry.platform.auth.service.SessionIssuer;
import com.popelry.platform.auth.service.SocialLoginService;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import com.popelry.platform.common.web.ApiResponse;
import com.popelry.platform.common.web.ClientIp;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Authentication endpoints, per API_SPEC §4.
 *
 * <p>Controllers stay thin on purpose: they translate HTTP to a service call and back. Every
 * security decision (rate limits, lockouts, token claims, reuse detection) lives in the service, so
 * it applies no matter which entry point reaches it.
 */
@RestController
@RequestMapping("/v1/auth")
public class AuthController {

  private final RegistrationService registration;
  private final AuthenticationService authentication;
  private final OtpService otp;
  private final SocialLoginService social;
  private final RefreshTokenService refresh;
  private final SessionRepository sessions;

  public AuthController(
      RegistrationService registration,
      AuthenticationService authentication,
      OtpService otp,
      SocialLoginService social,
      RefreshTokenService refresh,
      SessionRepository sessions) {
    this.registration = registration;
    this.authentication = authentication;
    this.otp = otp;
    this.social = social;
    this.refresh = refresh;
    this.sessions = sessions;
  }

  @PostMapping("/register")
  public ResponseEntity<ApiResponse<SessionResponse>> register(
      @Valid @RequestBody RegisterRequest request,
      @RequestHeader(value = "User-Agent", required = false) String userAgent,
      @ClientIp String ipAddress) {
    SessionIssuer.IssuedSession session =
        registration.register(
            new RegistrationService.RegistrationCommand(
                request.countryCode(),
                request.email(),
                request.phone(),
                request.password(),
                request.preferredLanguage(),
                request.preferredCityId(),
                request.bio(),
                request.interests()),
            userAgent,
            ipAddress);
    return ResponseEntity.status(HttpStatus.CREATED)
        .body(ApiResponse.ok(SessionResponse.of(session)));
  }

  @PostMapping("/login")
  public ApiResponse<SessionResponse> login(
      @Valid @RequestBody LoginRequest request,
      @RequestHeader(value = "User-Agent", required = false) String userAgent,
      @ClientIp String ipAddress) {
    AuthenticationService.LoginOutcome outcome =
        authentication.login(
            request.countryCode(), request.identifier(), request.password(), userAgent, ipAddress);

    return switch (outcome) {
      case AuthenticationService.LoginOutcome.Authenticated authenticated ->
          ApiResponse.ok(SessionResponse.of(authenticated.session()));
      case AuthenticationService.LoginOutcome.MfaRequired mfa ->
          // Deliberately a 401 with the challenge in details, which is what API_SPEC §2 defines
          // MFA_REQUIRED as. The alternative — a 200 with a partial session — is what lets a
          // half-authenticated client through a check that forgets to look.
          throw new BusinessRuleException(
              ErrorCode.MFA_REQUIRED,
              "A second factor is required to complete sign-in",
              Map.of(
                  "mfa_token", mfa.mfaToken(),
                  "mfa_method", mfa.mfaMethod() == null ? "TOTP" : mfa.mfaMethod(),
                  "expires_in", mfa.expiresInSeconds()));
    };
  }

  @PostMapping("/otp/request")
  public ResponseEntity<ApiResponse<Map<String, Object>>> requestOtp(
      @Valid @RequestBody OtpRequest request, @ClientIp String ipAddress) {
    OtpService.OtpRequestResult result =
        otp.request(
            request.countryCode(),
            request.phone(),
            request.purpose() == null ? "LOGIN" : request.purpose(),
            ipAddress);
    return ResponseEntity.status(HttpStatus.ACCEPTED)
        .body(
            ApiResponse.ok(
                Map.of(
                    "expires_in",
                        java.time.Duration.between(java.time.Instant.now(), result.expiresAt())
                            .toSeconds(),
                    "resend_after", result.resendAfter().toSeconds())));
  }

  @PostMapping("/otp/verify")
  public ApiResponse<SessionResponse> verifyOtp(
      @Valid @RequestBody OtpVerifyRequest request,
      @RequestHeader(value = "User-Agent", required = false) String userAgent,
      @ClientIp String ipAddress) {
    SessionIssuer.IssuedSession session =
        otp.verify(
            request.countryCode(),
            request.phone(),
            request.purpose() == null ? "LOGIN" : request.purpose(),
            request.otp(),
            userAgent,
            ipAddress);
    return ApiResponse.ok(SessionResponse.of(session));
  }

  @PostMapping("/social")
  public ApiResponse<SessionResponse> social(
      @Valid @RequestBody SocialRequest request,
      @RequestHeader(value = "User-Agent", required = false) String userAgent,
      @ClientIp String ipAddress) {
    SessionIssuer.IssuedSession session =
        social.login(
            request.provider().toUpperCase(java.util.Locale.ROOT),
            request.idToken(),
            request.countryCode(),
            userAgent,
            ipAddress);
    return ApiResponse.ok(SessionResponse.of(session));
  }

  @PostMapping("/refresh")
  public ApiResponse<SessionResponse> refreshToken(
      @Valid @RequestBody RefreshRequest request,
      @RequestHeader(value = "User-Agent", required = false) String userAgent,
      @ClientIp String ipAddress) {
    return ApiResponse.ok(
        SessionResponse.of(refresh.rotate(request.refreshToken(), userAgent, ipAddress)));
  }

  @PostMapping("/logout")
  public ResponseEntity<Void> logout(@AuthenticationPrincipal Jwt jwt) {
    AuthenticatedPrincipal principal = AuthenticatedPrincipal.from(jwt);
    if (principal.sessionFamilyId() != null) {
      refresh.revokeCurrentFamily(principal.sessionFamilyId());
    }
    return ResponseEntity.noContent().build();
  }

  @GetMapping("/sessions")
  public ApiResponse<List<SessionView>> sessions(@AuthenticationPrincipal Jwt jwt) {
    AuthenticatedPrincipal principal = AuthenticatedPrincipal.from(jwt);
    List<SessionView> views =
        sessions.activeSessions(principal.userId()).stream()
            .map(
                row ->
                    new SessionView(
                        row.familyId(),
                        row.issuedAt(),
                        row.expiresAt(),
                        row.userAgent(),
                        row.countryCode(),
                        row.familyId().equals(principal.sessionFamilyId())))
            .toList();
    return ApiResponse.ok(views);
  }

  @DeleteMapping("/sessions/{sessionId}")
  public ResponseEntity<Void> revokeSession(
      @AuthenticationPrincipal Jwt jwt, @PathVariable UUID sessionId) {
    AuthenticatedPrincipal principal = AuthenticatedPrincipal.from(jwt);
    refresh.revokeSession(principal.userId(), sessionId);
    return ResponseEntity.noContent().build();
  }

  // ------------------------------------------------------------------ DTOs

  public record RegisterRequest(
      @JsonProperty("country_code") @NotBlank String countryCode,
      @JsonProperty("email") String email,
      @JsonProperty("phone") String phone,
      @JsonProperty("password") String password,
      @JsonProperty("preferred_language") String preferredLanguage,
      @JsonProperty("preferred_city_id") UUID preferredCityId,
      @JsonProperty("bio") String bio,
      @JsonProperty("interests") List<String> interests) {}

  public record LoginRequest(
      @JsonProperty("country_code") @NotBlank String countryCode,
      @JsonProperty("identifier") @NotBlank String identifier,
      @JsonProperty("password") @NotBlank String password) {}

  public record OtpRequest(
      @JsonProperty("country_code") @NotBlank String countryCode,
      @JsonProperty("phone") @NotBlank String phone,
      @JsonProperty("purpose") String purpose) {}

  public record OtpVerifyRequest(
      @JsonProperty("country_code") @NotBlank String countryCode,
      @JsonProperty("phone") @NotBlank String phone,
      @JsonProperty("otp") @NotBlank String otp,
      @JsonProperty("purpose") String purpose) {}

  public record SocialRequest(
      @JsonProperty("provider") @NotBlank String provider,
      @JsonProperty("id_token") @NotBlank String idToken,
      @JsonProperty("country_code") @NotBlank String countryCode) {}

  public record RefreshRequest(@JsonProperty("refresh_token") @NotBlank String refreshToken) {}

  public record SessionResponse(
      @JsonProperty("user_id") UUID userId,
      @JsonProperty("access_token") String accessToken,
      @JsonProperty("token_type") String tokenType,
      @JsonProperty("expires_in") long expiresIn,
      @JsonProperty("refresh_token") String refreshToken,
      @JsonProperty("session_id") UUID sessionId,
      @JsonProperty("roles") List<String> roles,
      @JsonProperty("mfa_enrollment_required") boolean mfaEnrollmentRequired) {

    static SessionResponse of(SessionIssuer.IssuedSession session) {
      return new SessionResponse(
          session.userId(),
          session.accessToken(),
          "Bearer",
          session.expiresInSeconds(),
          session.refreshToken(),
          session.sessionFamilyId(),
          session.roles(),
          session.mfaEnrollmentRequired());
    }
  }

  public record SessionView(
      @JsonProperty("session_id") UUID sessionId,
      @JsonProperty("issued_at") java.time.Instant issuedAt,
      @JsonProperty("expires_at") java.time.Instant expiresAt,
      @JsonProperty("user_agent") String userAgent,
      @JsonProperty("country_code") String countryCode,
      @JsonProperty("current") boolean current) {}
}
