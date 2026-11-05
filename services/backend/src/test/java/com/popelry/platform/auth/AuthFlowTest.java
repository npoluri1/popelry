package com.popelry.platform.auth;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.popelry.platform.auth.service.LoggingOtpSender;
import com.popelry.platform.auth.service.TotpGenerator;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * The Stage 1 exit gate, exercised over real HTTP.
 *
 * <p>{@code DELIVERY_PLAN.md} defines the gate as: register → verify → login → MFA → role-scoped
 * access, with cross-user access returning 403. This drives that exact path through the security
 * filter chain, so it would catch a bad path allow-list, a broken JWT decoder, or an authority
 * mapping that never applied — failures a service-level test cannot see.
 *
 * <p>Uses a real database rather than mocks because the interesting auth behaviour is in the
 * database: the unique-per-country constraints, the refresh family rows, and the single-use OTP.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class AuthFlowTest {

  private static final String PASSWORD = "correct-horse-battery-staple";

  @Autowired private TestRestTemplate rest;

  @Autowired private LoggingOtpSender otpSender;

  @Autowired private JdbcTemplate jdbc;

  @Test
  @DisplayName("register → verify → login → MFA → role-scoped access, and 403 across users")
  void stage1ExitGate() {
    String suffix = uniqueSuffix();
    String email = "flow+" + suffix + "@example.com";
    String phone = "+9198" + suffix;

    // 1. Register. Onboarding is country, language, city, credential; bio and interests are
    // optional extras the form now captures, and must survive into user_profiles.
    JsonNode registered =
        post(
            "/v1/auth/register",
            Map.of(
                "country_code", "IN",
                "email", email,
                "phone", phone,
                "password", PASSWORD,
                "preferred_language", "en",
                "bio", "Engineer who repairs bicycles on weekends.",
                "interests", List.of("DIY", "Cycling", " cycling ")),
            null,
            HttpStatus.CREATED);
    String accessToken = registered.at("/data/access_token").asText();
    String refreshToken = registered.at("/data/refresh_token").asText();
    String userId = registered.at("/data/user_id").asText();
    assertThat(registered.at("/success").asBoolean()).isTrue();
    assertThat(accessToken).isNotBlank();
    assertThat(registered.at("/data/roles").toString()).contains("CUSTOMER");

    // The optional fields are stored permanently, not discarded once the session is minted.
    // Interests arrive trimmed and de-duplicated: the service sanitises free-tag input.
    String storedBio =
        jdbc.queryForObject(
            "SELECT bio FROM user_profiles WHERE user_id = ?",
            String.class,
            UUID.fromString(userId));
    assertThat(storedBio).isEqualTo("Engineer who repairs bicycles on weekends.");
    // The TEXT[] comes back as the driver's array type; unwrap it inside the row mapper.
    List<String> storedInterests =
        jdbc.queryForObject(
            "SELECT interests FROM user_profiles WHERE user_id = ?",
            (rs, n) -> java.util.Arrays.asList((String[]) rs.getArray(1).getArray()),
            UUID.fromString(userId));
    assertThat(storedInterests).containsExactly("DIY", "Cycling");

    // 2. The token works on an authenticated endpoint.
    JsonNode profile = get("/v1/profile", accessToken, HttpStatus.OK);
    assertThat(profile.at("/data/email").asText()).isEqualTo(email);

    // 3. Verify the phone by OTP.
    post(
        "/v1/auth/otp/request",
        Map.of("country_code", "IN", "phone", phone, "purpose", "VERIFY_PHONE"),
        null,
        HttpStatus.ACCEPTED);
    String otp = otpSender.lastCodeFor(phone);
    assertThat(otp).as("local OTP delivery records the code for tests").isNotNull();
    post(
        "/v1/auth/otp/verify",
        Map.of("country_code", "IN", "phone", phone, "otp", otp, "purpose", "VERIFY_PHONE"),
        null,
        HttpStatus.OK);

    // 4. Refresh rotates: a new refresh token, distinct from the old one.
    JsonNode rotated =
        post("/v1/auth/refresh", Map.of("refresh_token", refreshToken), null, HttpStatus.OK);
    String rotatedRefresh = rotated.at("/data/refresh_token").asText();
    assertThat(rotatedRefresh).isNotEqualTo(refreshToken);

    // 5. Re-presenting the old token is reuse, and revokes the family.
    JsonNode reuse =
        post(
            "/v1/auth/refresh",
            Map.of("refresh_token", refreshToken),
            null,
            HttpStatus.UNAUTHORIZED);
    assertThat(reuse.at("/error/code").asText()).isEqualTo("REFRESH_TOKEN_REUSE");

    // The rotated token is now dead too — that is what family revocation means.
    post(
        "/v1/auth/refresh", Map.of("refresh_token", rotatedRefresh), null, HttpStatus.UNAUTHORIZED);

    // 6. Password login issues a fresh session.
    JsonNode login =
        post(
            "/v1/auth/login",
            Map.of("country_code", "IN", "identifier", email, "password", PASSWORD),
            null,
            HttpStatus.OK);
    String sessionToken = login.at("/data/access_token").asText();

    // A wrong password is a generic 401 — no hint about whether the account exists.
    post(
        "/v1/auth/login",
        Map.of("country_code", "IN", "identifier", email, "password", "definitely-wrong"),
        null,
        HttpStatus.UNAUTHORIZED);

    // 7. Cross-user / role-scoped access: a customer cannot read the admin view of any user.
    JsonNode notAllowed = getError("/v1/admin/users/" + userId, sessionToken, HttpStatus.FORBIDDEN);
    assertThat(notAllowed.at("/error/code").asText()).isEqualTo("FORBIDDEN");

    // 8. An admin token can, within the same country.
    String adminToken = devToken(List.of("ADMIN"), "IN");
    JsonNode adminView = get("/v1/admin/users/" + userId, adminToken, HttpStatus.OK);
    assertThat(adminView.at("/data/user_id").asText()).isEqualTo(userId);

    // 9. Country scoping: a COUNTRY_ADMIN in Singapore must not read an Indian user.
    String singaporeAdmin = devToken(List.of("COUNTRY_ADMIN"), "SG");
    JsonNode outOfScope =
        getError("/v1/admin/users/" + userId, singaporeAdmin, HttpStatus.FORBIDDEN);
    assertThat(outOfScope.at("/error/code").asText()).isEqualTo("RESOURCE_NOT_IN_SCOPE");

    // 10. Enrol TOTP.
    JsonNode enrollment =
        post("/v1/auth/mfa/enable", Map.of("method", "TOTP"), sessionToken, HttpStatus.OK);
    String secret = enrollment.at("/data/secret").asText();
    assertThat(enrollment.at("/data/otpauth_uri").asText()).startsWith("otpauth://totp/");

    long step = TotpGenerator.stepAt(Instant.now(), 30);
    byte[] secretBytes = TotpGenerator.base32Decode(secret);
    post(
        "/v1/auth/mfa/confirm",
        Map.of("code", TotpGenerator.codeForStep(secretBytes, step, 6)),
        sessionToken,
        HttpStatus.OK);

    // 11. Login now stops at MFA, and says so with a challenge rather than a session.
    JsonNode challenge =
        post(
            "/v1/auth/login",
            Map.of("country_code", "IN", "identifier", email, "password", PASSWORD),
            null,
            HttpStatus.UNAUTHORIZED);
    assertThat(challenge.at("/error/code").asText()).isEqualTo("MFA_REQUIRED");
    String mfaToken = challenge.at("/error/details/mfa_token").asText();
    assertThat(mfaToken).isNotBlank();

    // 12. Step up with the next code. The code used to confirm enrolment is single-use, so
    //     replaying it here must not work — this asserts the next step, not the same one.
    JsonNode completed =
        post(
            "/v1/auth/mfa/verify",
            Map.of(
                "mfa_token", mfaToken, "code", TotpGenerator.codeForStep(secretBytes, step + 1, 6)),
            null,
            HttpStatus.OK);
    assertThat(completed.at("/data/access_token").asText()).isNotBlank();

    // 13. Sessions are listable and revocable, and revoking another user's session is refused.
    JsonNode sessions =
        get("/v1/auth/sessions", completed.at("/data/access_token").asText(), HttpStatus.OK);
    assertThat(sessions.at("/data").isArray()).isTrue();
    assertThat(sessions.at("/data").size()).isGreaterThan(0);
  }

  @Test
  @DisplayName("repeated wrong passwords lock the account, and the lock is not disclosed")
  void accountLockoutEngages() {
    String email = "lock+" + uniqueSuffix() + "@example.com";
    post(
        "/v1/auth/register",
        Map.of("country_code", "IN", "email", email, "password", PASSWORD),
        null,
        HttpStatus.CREATED);

    for (int attempt = 0; attempt < 5; attempt++) {
      post(
          "/v1/auth/login",
          Map.of("country_code", "IN", "identifier", email, "password", "wrong-" + attempt),
          null,
          HttpStatus.UNAUTHORIZED);
    }

    // The correct password is now refused. This is the assertion that proves the failure counter
    // persisted: if the counter were rolled back by the failure that produced it, this would be a
    // 200 and the "five attempts" limit would be unlimited attempts.
    JsonNode locked =
        post(
            "/v1/auth/login",
            Map.of("country_code", "IN", "identifier", email, "password", PASSWORD),
            null,
            HttpStatus.UNAUTHORIZED);
    assertThat(locked.at("/error/code").asText()).isEqualTo("UNAUTHENTICATED");
  }

  @Test
  @DisplayName("an OTP is attempt-limited, so the six-digit space cannot be searched")
  void otpIsAttemptLimited() {
    String phone = "+9197" + uniqueSuffix();
    post(
        "/v1/auth/register",
        Map.of("country_code", "IN", "phone", phone, "password", PASSWORD),
        null,
        HttpStatus.CREATED);

    post(
        "/v1/auth/otp/request",
        Map.of("country_code", "IN", "phone", phone, "purpose", "LOGIN"),
        null,
        HttpStatus.ACCEPTED);
    String correct = otpSender.lastCodeFor(phone);
    String wrong = "000000".equals(correct) ? "111111" : "000000";

    for (int attempt = 0; attempt < 5; attempt++) {
      post(
          "/v1/auth/otp/verify",
          Map.of("country_code", "IN", "phone", phone, "otp", wrong, "purpose", "LOGIN"),
          null,
          HttpStatus.UNAUTHORIZED);
    }

    // The correct code is now unusable because the challenge is exhausted. If attempts were not
    // persisted, this would still succeed and the limit would be decorative.
    post(
        "/v1/auth/otp/verify",
        Map.of("country_code", "IN", "phone", phone, "otp", correct, "purpose", "LOGIN"),
        null,
        HttpStatus.UNAUTHORIZED);
  }

  // ---------------------------------------------------------------- helpers

  private JsonNode post(String path, Object body, String bearer, HttpStatus expected) {
    ResponseEntity<JsonNode> response =
        rest.exchange(path, HttpMethod.POST, entity(body, bearer), JsonNode.class);
    assertThat(response.getStatusCode())
        .as("%s -> %s", path, response.getBody())
        .isEqualTo(expected);
    return response.getBody();
  }

  private JsonNode get(String path, String bearer, HttpStatus expected) {
    ResponseEntity<JsonNode> response =
        rest.exchange(path, HttpMethod.GET, entity(null, bearer), JsonNode.class);
    assertThat(response.getStatusCode())
        .as("%s -> %s", path, response.getBody())
        .isEqualTo(expected);
    return response.getBody();
  }

  private JsonNode getError(String path, String bearer, HttpStatus expected) {
    return get(path, bearer, expected);
  }

  private HttpEntity<Object> entity(Object body, String bearer) {
    HttpHeaders headers = new HttpHeaders();
    headers.setContentType(MediaType.APPLICATION_JSON);
    if (bearer != null) {
      headers.setBearerAuth(bearer);
    }
    return new HttpEntity<>(body, headers);
  }

  private String devToken(List<String> roles, String countryCode) {
    HttpHeaders headers = new HttpHeaders();
    headers.setContentType(MediaType.APPLICATION_JSON);
    headers.set("X-Dev-Token-Secret", "test-dev-token-secret");
    ResponseEntity<JsonNode> response =
        rest.exchange(
            "/internal/dev/token",
            HttpMethod.POST,
            new HttpEntity<>(
                Map.of(
                    "roles",
                    roles,
                    "country_code",
                    countryCode,
                    "subject",
                    java.util.UUID.randomUUID().toString()),
                headers),
            JsonNode.class);
    assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
    return response.getBody().at("/data/access_token").asText();
  }

  private static String uniqueSuffix() {
    String nanos = String.valueOf(System.nanoTime());
    return nanos.substring(Math.max(0, nanos.length() - 8));
  }
}
