package com.popelry.platform.config;

import static org.assertj.core.api.Assertions.assertThat;

import com.popelry.platform.support.ApiTestSupport;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

/**
 * The service-to-service boundary.
 *
 * <p>{@code /internal/**} used to be permitted at the filter chain with the network as its only
 * boundary, and a single controller checked a header whose value was the literal {@code
 * ai-platform} — an identifier, not authentication. These assertions pin the replacement: the whole
 * surface needs the configured token, and the dev token endpoint (which has its own gate) is not
 * caught by it.
 */
class InternalServiceAuthTest extends ApiTestSupport {

  private ResponseEntity<String> internalCatalog(String token) {
    HttpHeaders headers = new HttpHeaders();
    if (token != null) {
      headers.set("X-Internal-Call", token);
    }
    return rest.exchange(
        "/internal/catalog/keys", HttpMethod.GET, new HttpEntity<>(headers), String.class);
  }

  @Test
  @DisplayName("an internal endpoint with no service token is refused")
  void missingTokenIsRefused() {
    assertThat(internalCatalog(null).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
  }

  @Test
  @DisplayName("a wrong service token is refused")
  void wrongTokenIsRefused() {
    assertThat(internalCatalog("not-the-token").getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
  }

  @Test
  @DisplayName("the configured service token is accepted")
  void configuredTokenIsAccepted() {
    ResponseEntity<String> response = internalCatalog("ai-platform");

    // 200 means the filter let it through and the controller's own allow-list also accepted it.
    assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
    assertThat(response.getBody()).contains("AI_TECHNOLOGY");
  }

  @Test
  @DisplayName("the dev token endpoint keeps its own gate and is not blocked by the service filter")
  void devTokenEndpointHasItsOwnGate() {
    // If the service filter also covered /internal/dev, this would 403 regardless of the dev
    // secret. Minting successfully proves the exclusion.
    String token = devToken(List.of("CUSTOMER"), "IN");
    assertThat(token).isNotBlank();
  }
}
