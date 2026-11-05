package com.popelry.platform.notification.api;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.popelry.platform.auth.AuthenticatedPrincipal;
import com.popelry.platform.common.web.ApiResponse;
import com.popelry.platform.notification.service.NotificationService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.util.Locale;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Push device registration — Stage 7, item C1.
 *
 * <p>Authenticated: the token is bound to the caller's identity, never accepted for an arbitrary
 * user id in the body. A device may hold tokens for several accounts only by registering each one
 * under its own session — which is what makes the token-keyed upsert safe.
 *
 * <p>The raw token is never echoed back. The client already has it; returning it would only put a
 * delivery credential in a response body and a proxy log.
 */
@RestController
@RequestMapping("/v1/notifications/device-tokens")
public class DeviceTokenController {

  private final NotificationService notifications;

  public DeviceTokenController(NotificationService notifications) {
    this.notifications = notifications;
  }

  @PostMapping
  public ResponseEntity<ApiResponse<RegisteredView>> register(
      @AuthenticationPrincipal Jwt jwt, @Valid @RequestBody RegisterRequest request) {
    AuthenticatedPrincipal principal = AuthenticatedPrincipal.from(jwt);
    UUID id =
        notifications.registerDevice(
            principal.userId(),
            request.platform(),
            request.token(),
            request.locale(),
            request.appVersion());
    return ResponseEntity.status(HttpStatus.CREATED)
        .body(
            ApiResponse.ok(
                new RegisteredView(
                    id,
                    request.platform().trim().toUpperCase(Locale.ROOT),
                    request.token().length())));
  }

  /**
   * Revokes a token — sign-out.
   *
   * <p>A POST rather than a DELETE with the token in the path or query: a push token contains
   * colons and slashes and is a credential, so it belongs in a body the framework will not write to
   * an access log.
   */
  @PostMapping("/revoke")
  public ApiResponse<RevokedView> revoke(
      @AuthenticationPrincipal Jwt jwt, @Valid @RequestBody RevokeRequest request) {
    AuthenticatedPrincipal principal = AuthenticatedPrincipal.from(jwt);
    boolean revoked = notifications.revokeDevice(principal.userId(), request.token());
    return ApiResponse.ok(new RevokedView(revoked));
  }

  public record RegisterRequest(
      @NotBlank @Pattern(regexp = "(?i)ios|android|web") String platform,
      @NotBlank @Size(max = 512) String token,
      @Size(max = 10) String locale,
      @JsonProperty("app_version") @Size(max = 40) String appVersion) {}

  public record RevokeRequest(@NotBlank @Size(max = 512) String token) {}

  public record RegisteredView(
      UUID id, String platform, @JsonProperty("token_length") int tokenLength) {}

  public record RevokedView(boolean revoked) {}
}
