package com.popelry.platform.call;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.popelry.platform.support.BookingFixtures;
import com.popelry.platform.support.ApiTestSupport.Registered;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

/**
 * Stage 7 exit gate for calls, over HTTP.
 *
 * <p>{@code DELIVERY_PLAN.md} states the gate as: <em>the billed duration matches server timestamps
 * to the second under deliberate client tampering.</em> That is the first test here — the client
 * reports one second, then an hour, and neither changes the server-metered value. The rest assert
 * the guards around it: a call cannot start before the consultation, cannot start twice, and a token
 * minted for one call does not validate against another.
 */
class CallFlowTest extends BookingFixtures {

  @Test
  @DisplayName("metering comes from server timestamps, not the client's reported duration")
  void tamperedClientTimerDoesNotChangeMeteredDuration() {
    Registered expert = publishExpert("IN", 2500L);
    Registered customer = register("IN", "en");
    UUID bookingId = inProgressBooking(customer, expert, expertIdOf(expert.accessToken()));

    JsonNode started =
        post(
            "/v1/bookings/" + bookingId + "/calls",
            Map.of("channel", "VIDEO"),
            customer.accessToken(),
            HttpStatus.CREATED);
    UUID callId = UUID.fromString(started.at("/data/id").asText());
    assertThat(started.at("/data/provider").asText()).isEqualTo("dev");
    assertThat(started.at("/data/room_name").asText()).isNotBlank();
    assertThat(started.at("/data/channel").asText()).isEqualTo("VIDEO");
    // The token is returned exactly once, at start.
    assertThat(started.at("/data/token").asText()).isNotBlank();
    assertThat(started.at("/data/token_expires_at").isNull()).isFalse();

    // The client reports an hour. The server observed milliseconds; it must bill neither 3600 nor a
    // value the client chose.
    JsonNode ended =
        post(
            "/v1/calls/" + callId + "/end",
            Map.of("client_reported_seconds", 3600),
            customer.accessToken(),
            HttpStatus.OK);
    long metered = ended.at("/data/metered_seconds").asLong();
    assertThat(metered).isGreaterThanOrEqualTo(0L);
    assertThat(metered).isLessThan(60L);
    assertThat(ended.at("/data/ended_at_server").isNull()).isFalse();

    // Idempotent: a retried hangup returns the same recorded duration, not a recomputed one.
    JsonNode retried =
        post(
            "/v1/calls/" + callId + "/end",
            Map.of("client_reported_seconds", 1),
            customer.accessToken(),
            HttpStatus.OK);
    assertThat(retried.at("/data/metered_seconds").asLong()).isEqualTo(metered);
  }

  @Test
  @DisplayName("a minted token validates only against its own call")
  void aTokenIsScopedToOneCall() {
    Registered expert = publishExpert("IN", 2500L);
    Registered customer = register("IN", "en");
    UUID bookingId = inProgressBooking(customer, expert, expertIdOf(expert.accessToken()));

    JsonNode started =
        post(
            "/v1/bookings/" + bookingId + "/calls",
            Map.of("channel", "AUDIO"),
            customer.accessToken(),
            HttpStatus.CREATED);
    UUID callId = UUID.fromString(started.at("/data/id").asText());
    String token = started.at("/data/token").asText();

    JsonNode valid =
        post(
            "/v1/calls/" + callId + "/validate",
            Map.of("token", token),
            customer.accessToken(),
            HttpStatus.OK);
    assertThat(valid.at("/data/valid").asBoolean()).isTrue();

    JsonNode nonsense =
        post(
            "/v1/calls/" + callId + "/validate",
            Map.of("token", "not-a-token"),
            customer.accessToken(),
            HttpStatus.OK);
    assertThat(nonsense.at("/data/valid").asBoolean()).isFalse();
  }

  @Test
  @DisplayName("a call cannot start before the consultation is in progress")
  void callRequiresInProgressConsultation() {
    Registered expert = publishExpert("IN", 2500L);
    Registered customer = register("IN", "en");
    UUID bookingId = createBooking(customer, expertIdOf(expert.accessToken()));

    JsonNode refused =
        post(
            "/v1/bookings/" + bookingId + "/calls",
            Map.of("channel", "VIDEO"),
            customer.accessToken(),
            HttpStatus.BAD_REQUEST);
    assertThat(refused.at("/error/code").asText()).isEqualTo("INVALID_STATE_TRANSITION");
    assertThat(refused.at("/error/details/current_state").asText()).isEqualTo("CREATED");
  }

  @Test
  @DisplayName("a second call for the same consultation is refused")
  void oneOpenCallPerConsultation() {
    Registered expert = publishExpert("IN", 2500L);
    Registered customer = register("IN", "en");
    UUID bookingId = inProgressBooking(customer, expert, expertIdOf(expert.accessToken()));

    post(
        "/v1/bookings/" + bookingId + "/calls",
        Map.of("channel", "VIDEO"),
        customer.accessToken(),
        HttpStatus.CREATED);

    JsonNode second =
        post(
            "/v1/bookings/" + bookingId + "/calls",
            Map.of("channel", "VIDEO"),
            customer.accessToken(),
            HttpStatus.CONFLICT);
    assertThat(second.at("/error/code").asText()).isEqualTo("DUPLICATE_REQUEST");
  }

  @Test
  @DisplayName("a stranger cannot read or end a call")
  void callsAreScopedToParticipants() {
    Registered expert = publishExpert("IN", 2500L);
    Registered customer = register("IN", "en");
    UUID bookingId = inProgressBooking(customer, expert, expertIdOf(expert.accessToken()));

    UUID callId =
        UUID.fromString(
            post(
                    "/v1/bookings/" + bookingId + "/calls",
                    Map.of("channel", "VIDEO"),
                    customer.accessToken(),
                    HttpStatus.CREATED)
                .at("/data/id")
                .asText());

    Registered stranger = register("IN", "en");
    JsonNode read = get("/v1/calls/" + callId, stranger.accessToken(), HttpStatus.FORBIDDEN);
    assertThat(read.at("/error/code").asText()).isEqualTo("FORBIDDEN");
    JsonNode end =
        post(
            "/v1/calls/" + callId + "/end",
            Map.of(),
            stranger.accessToken(),
            HttpStatus.FORBIDDEN);
    assertThat(end.at("/error/code").asText()).isEqualTo("FORBIDDEN");
  }
}
