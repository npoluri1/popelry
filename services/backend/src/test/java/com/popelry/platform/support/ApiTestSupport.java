package com.popelry.platform.support;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;

/**
 * Shared plumbing for tests that drive the API over real HTTP.
 *
 * <p>Every test class that extends this shares one Spring context. That is not an optimisation
 * detail: a fresh context per class costs thirty seconds of Flyway and Hibernate startup, and a
 * suite that slow stops being run.
 *
 * <p>HTTP rather than service calls on purpose. The failures worth catching in this layer are the
 * ones that live between the layers — a path allow-list that does not match, an authority that
 * never made it onto the principal, a 403 rendered as a 500 by the exception handler. A
 * service-level test asserts the same logic while being blind to all of it.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
public abstract class ApiTestSupport {

  protected static final String PASSWORD = "correct-horse-battery-staple";
  private static final String DEV_TOKEN_SECRET_HEADER = "X-Dev-Token-Secret";
  protected static final String DEV_TOKEN_SECRET = "test-dev-token-secret";

  @Autowired protected TestRestTemplate rest;

  // ------------------------------------------------------------------ requests

  protected JsonNode get(String path, String bearer, HttpStatus expected) {
    return exchange(HttpMethod.GET, path, null, bearer, expected);
  }

  protected JsonNode post(String path, Object body, String bearer, HttpStatus expected) {
    return exchange(HttpMethod.POST, path, body, bearer, expected);
  }

  protected JsonNode patch(String path, Object body, String bearer, HttpStatus expected) {
    return exchange(HttpMethod.PATCH, path, body, bearer, expected);
  }

  protected JsonNode put(String path, Object body, String bearer, HttpStatus expected) {
    return exchange(HttpMethod.PUT, path, body, bearer, expected);
  }

  protected JsonNode delete(String path, String bearer, HttpStatus expected) {
    return exchange(HttpMethod.DELETE, path, null, bearer, expected);
  }

  protected JsonNode exchange(
      HttpMethod method, String path, Object body, String bearer, HttpStatus expected) {
    ResponseEntity<JsonNode> response =
        rest.exchange(path, method, entity(body, bearer), JsonNode.class);
    assertThat(response.getStatusCode())
        .as("%s %s -> %s", method, path, response.getBody())
        .isEqualTo(expected);
    return response.getBody();
  }

  private HttpEntity<Object> entity(Object body, String bearer) {
    HttpHeaders headers = new HttpHeaders();
    headers.setContentType(MediaType.APPLICATION_JSON);
    if (bearer != null) {
      headers.setBearerAuth(bearer);
    }
    return new HttpEntity<>(body, headers);
  }

  // ---------------------------------------------------------------- identities

  /**
   * A token minted by the local-only dev endpoint.
   *
   * <p>Used for roles that have no self-service path — an administrator cannot register as an
   * administrator, which is the point. The endpoint requires its own shared secret and is disabled
   * outside local and test.
   */
  protected String devToken(List<String> roles, String countryCode) {
    HttpHeaders headers = new HttpHeaders();
    headers.setContentType(MediaType.APPLICATION_JSON);
    headers.set(DEV_TOKEN_SECRET_HEADER, DEV_TOKEN_SECRET);
    ResponseEntity<JsonNode> response =
        rest.exchange(
            "/internal/dev/token",
            HttpMethod.POST,
            new HttpEntity<>(
                Map.of(
                    "roles", roles,
                    "country_code", countryCode,
                    "subject", UUID.randomUUID().toString()),
                headers),
            JsonNode.class);
    assertThat(response.getStatusCode()).as("dev token mint").isEqualTo(HttpStatus.OK);
    return response.getBody().at("/data/access_token").asText();
  }

  protected String devToken(List<String> roles, String countryCode, UUID subject) {
    HttpHeaders headers = new HttpHeaders();
    headers.setContentType(MediaType.APPLICATION_JSON);
    headers.set(DEV_TOKEN_SECRET_HEADER, DEV_TOKEN_SECRET);
    ResponseEntity<JsonNode> response =
        rest.exchange(
            "/internal/dev/token",
            HttpMethod.POST,
            new HttpEntity<>(
                Map.of("roles", roles, "country_code", countryCode, "subject", subject.toString()),
                headers),
            JsonNode.class);
    assertThat(response.getStatusCode()).as("dev token mint").isEqualTo(HttpStatus.OK);
    return response.getBody().at("/data/access_token").asText();
  }

  /** Registers a customer and returns the identity plus its access token. */
  protected Registered register(String countryCode, String preferredLanguage) {
    String suffix = uniqueSuffix();
    String email = "t" + suffix + "@example.com";
    String phone = "+9199" + suffix;

    JsonNode body =
        post(
            "/v1/auth/register",
            Map.of(
                "country_code", countryCode,
                "email", email,
                "phone", phone,
                "password", PASSWORD,
                "preferred_language", preferredLanguage),
            null,
            HttpStatus.CREATED);

    return new Registered(
        UUID.fromString(body.at("/data/user_id").asText()),
        body.at("/data/access_token").asText(),
        body.at("/data/refresh_token").asText(),
        email,
        phone);
  }

  /** Unique enough to avoid collisions across a suite that shares one database. */
  protected static String uniqueSuffix() {
    String nanos = String.valueOf(System.nanoTime());
    return nanos.substring(Math.max(0, nanos.length() - 8));
  }

  public record Registered(
      UUID userId, String accessToken, String refreshToken, String email, String phone) {}
}
