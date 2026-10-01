package com.popelry.platform.expert;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.popelry.platform.support.ApiTestSupport;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

/**
 * The boundary between a public expert read and an authenticated expert sub-resource.
 *
 * <p>This is here because the two were conflated. The public matcher used to require the expert id
 * to be a UUID, so a malformed id — which is exactly what a client sends when it uses one of the
 * bundled seed ids, {@code exp_aarav} — fell through to the authenticated rule and got a {@code 401
 * UNAUTHENTICATED}. A caller reading a public profile was told to authenticate, and authenticating
 * would not have helped. The assertions below pin both halves: a bad id is a client error (400),
 * and the reserved {@code /me} path still demands a token (401).
 */
class PublicExpertReadTest extends ApiTestSupport {

  @Test
  @DisplayName("a malformed expert id on a public read is a 400, never a 401")
  void malformedExpertIdIsAClientError() {
    // 401 here was the defect: it told the client to authenticate against a public endpoint.
    get("/v1/experts/exp_aarav", null, HttpStatus.BAD_REQUEST);
    get("/v1/experts/exp_aarav/availability", null, HttpStatus.BAD_REQUEST);
  }

  @Test
  @DisplayName("the reserved /me path still requires a token")
  void reservedSegmentStaysProtected() {
    JsonNode response = get("/v1/experts/me", null, HttpStatus.UNAUTHORIZED);
    assertThat(response.at("/error/code").asText()).isEqualTo("UNAUTHENTICATED");
  }

  @Test
  @DisplayName("a real expert id is readable anonymously, with its availability")
  void realExpertIsPubliclyReadable() {
    JsonNode list = get("/v1/experts?limit=1", null, HttpStatus.OK);
    String expertId = list.at("/data/experts/0/expert_id").asText();
    assertThat(expertId)
        .as("the seeded supply must be present for this test to mean anything")
        .isNotBlank();

    get("/v1/experts/" + expertId, null, HttpStatus.OK);
    get("/v1/experts/" + expertId + "/availability", null, HttpStatus.OK);
  }
}
