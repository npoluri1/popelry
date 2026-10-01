package com.popelry.platform.notification;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.popelry.platform.support.ApiTestSupport;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

/**
 * Stage 7, item C1 — device registration over HTTP.
 *
 * <p>The registration is keyed by the push token itself, so the assertions that matter are the ones
 * about repetition: re-registering the same token returns the same row (no accumulation), and
 * revoking it is idempotent. A token echoed back in the response would be a credential in a log, so
 * the response deliberately does not carry one.
 */
class NotificationFlowTest extends ApiTestSupport {

  @Test
  @DisplayName("a device token registers idempotently, is owned by the caller, and revokes")
  void registerAndRevoke() {
    Registered customer = register("IN", "en");
    String token = "fcm-" + uniqueSuffix();

    JsonNode registered =
        post(
            "/v1/notifications/device-tokens",
            Map.of("platform", "android", "token", token, "locale", "en", "app_version", "1.0.0"),
            customer.accessToken(),
            HttpStatus.CREATED);
    UUID id = UUID.fromString(registered.at("/data/id").asText());
    assertThat(registered.at("/data/platform").asText()).isEqualTo("ANDROID");
    // The token itself is never echoed.
    assertThat(registered.toString()).doesNotContain(token);

    // Re-registering the same token is the same row, not a second one.
    JsonNode again =
        post(
            "/v1/notifications/device-tokens",
            Map.of("platform", "android", "token", token),
            customer.accessToken(),
            HttpStatus.CREATED);
    assertThat(again.at("/data/id").asText()).isEqualTo(id.toString());

    JsonNode revoked =
        post(
            "/v1/notifications/device-tokens/revoke",
            Map.of("token", token),
            customer.accessToken(),
            HttpStatus.OK);
    assertThat(revoked.at("/data/revoked").asBoolean()).isTrue();

    // Revoking again is a no-op, not an error.
    JsonNode revokedAgain =
        post(
            "/v1/notifications/device-tokens/revoke",
            Map.of("token", token),
            customer.accessToken(),
            HttpStatus.OK);
    assertThat(revokedAgain.at("/data/revoked").asBoolean()).isFalse();
  }

  @Test
  @DisplayName("an unknown platform is rejected")
  void unknownPlatformIsRejected() {
    Registered customer = register("IN", "en");
    JsonNode rejected =
        post(
            "/v1/notifications/device-tokens",
            Map.of("platform", "symbian", "token", "tok-" + uniqueSuffix()),
            customer.accessToken(),
            HttpStatus.BAD_REQUEST);
    assertThat(rejected.at("/error/code").asText()).isEqualTo("VALIDATION_ERROR");
  }

  @Test
  @DisplayName("device registration requires a session")
  void requiresAuthentication() {
    post(
        "/v1/notifications/device-tokens",
        Map.of("platform", "ios", "token", "tok-" + uniqueSuffix()),
        null,
        HttpStatus.UNAUTHORIZED);
  }
}
