package com.popelry.platform.auth;

import com.popelry.platform.auth.repository.UserRepository;
import com.popelry.platform.common.error.ApiErrorResponse;
import com.popelry.platform.common.error.ErrorCode;
import com.popelry.platform.common.web.ApiResponse;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Local-only token mint.
 *
 * <p>Exists because "there is no way to obtain a token" makes every authenticated endpoint
 * untestable, and an untestable authorization path is where the next defect hides.
 *
 * <p>Two independent gates, deliberately: the endpoint must be enabled by configuration
 * <em>and</em> the caller must present a shared secret. A bare boolean is something that gets
 * flipped on in a deployed environment by someone debugging at 2am; a boolean plus a secret that is
 * empty by default cannot be. Even enabled, it only ever mints a token for the roles asked for — it
 * cannot create a user or read state.
 */
@RestController
@RequestMapping("/internal/dev")
public class DevTokenController {

  private final AuthProperties properties;
  private final TokenService tokens;
  private final UserRepository users;

  public DevTokenController(AuthProperties properties, TokenService tokens, UserRepository users) {
    this.properties = properties;
    this.tokens = tokens;
    this.users = users;
  }

  @PostMapping("/token")
  public ResponseEntity<?> mint(
      @RequestHeader(value = "X-Dev-Token-Secret", required = false) String secret,
      @RequestBody DevTokenRequest request) {
    AuthProperties.Dev dev = properties.getDev();
    if (!dev.isTokenEndpointEnabled()
        || dev.getTokenSecret() == null
        || dev.getTokenSecret().isBlank()) {
      return forbidden("The dev token endpoint is disabled");
    }
    if (secret == null || !TokenCodec.constantTimeEquals(secret, dev.getTokenSecret())) {
      return forbidden("A valid X-Dev-Token-Secret header is required");
    }

    List<String> roles =
        request.roles() == null || request.roles().isEmpty()
            ? List.of("CUSTOMER")
            : List.copyOf(request.roles());
    String countryCode = request.countryCode() == null ? "IN" : request.countryCode();
    UUID subject =
        request.subject() == null ? UUID.randomUUID() : UUID.fromString(request.subject());

    TokenService.IssuedToken token =
        tokens.mintAccessToken(
            subject, countryCode, roles, users.permissionCodesForRoles(roles), null);

    return ResponseEntity.ok(
        ApiResponse.ok(
            Map.of(
                "access_token",
                token.token(),
                "token_type",
                "Bearer",
                "expires_in",
                token.expiresInSeconds(),
                "subject",
                subject.toString(),
                "roles",
                roles,
                "country_code",
                countryCode)));
  }

  private static ResponseEntity<ApiErrorResponse> forbidden(String message) {
    return ResponseEntity.status(ErrorCode.FORBIDDEN.httpStatus())
        .body(ApiErrorResponse.of(ErrorCode.FORBIDDEN, message, Map.of()));
  }

  /**
   * {@code roles} and {@code country_code} drive the claims; nothing here is persisted.
   *
   * <p>Snake case because Jackson is configured to reject unknown properties — a client bug is a
   * 400 rather than a silently ignored field — so the wire name has to match exactly.
   */
  public record DevTokenRequest(
      @com.fasterxml.jackson.annotation.JsonProperty("subject") String subject,
      @com.fasterxml.jackson.annotation.JsonProperty("roles") List<String> roles,
      @com.fasterxml.jackson.annotation.JsonProperty("country_code") String countryCode) {}
}
