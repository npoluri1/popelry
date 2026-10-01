package com.popelry.platform.review;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.popelry.platform.support.ApiTestSupport.Registered;
import com.popelry.platform.support.BookingFixtures;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

/**
 * Stage 8, item D7 — the staff complaints queue.
 *
 * <p>The customer files; the operator reads the queue, sees it, and resolves it. The assertions
 * carry both halves: a customer cannot reach the queue, and a resolution is a recorded state with
 * the note that closed it.
 */
class AdminComplaintQueueTest extends BookingFixtures {

  @Test
  @DisplayName("a MEDIUM complaint appears in the queue and a resolution closes it")
  void queueAndResolve() {
    Registered expert = publishExpert("IN", 2500L);
    Registered customer = register("IN", "en");
    UUID bookingId = completedBooking(customer, expert, expertIdOf(expert.accessToken()));

    JsonNode filed =
        post(
            "/v1/complaints",
            Map.of(
                "booking_id", bookingId.toString(),
                "category", "QUALITY",
                "severity", "MEDIUM",
                "description", "the advice was generic"),
            customer.accessToken(),
            HttpStatus.CREATED);
    UUID complaintId = UUID.fromString(filed.at("/data/id").asText());

    // A customer cannot read the operator queue.
    JsonNode forbidden = get("/v1/admin/complaints", customer.accessToken(), HttpStatus.FORBIDDEN);
    assertThat(forbidden.at("/error/code").asText()).isEqualTo("FORBIDDEN");

    Registered ops = register("IN", "en");
    String staff = devToken(List.of("SUPPORT"), "IN", ops.userId());

    JsonNode queue = get("/v1/admin/complaints?state=OPEN", staff, HttpStatus.OK);
    assertThat(queue.at("/data").findValuesAsText("id")).contains(complaintId.toString());

    JsonNode summary = get("/v1/admin/complaints/summary", staff, HttpStatus.OK);
    assertThat(summary.at("/data/MEDIUM").isNumber()).isTrue();

    // Closing without a note is refused.
    JsonNode noNote =
        post(
            "/v1/admin/complaints/" + complaintId + "/resolve",
            Map.of("status", "RESOLVED"),
            staff,
            HttpStatus.BAD_REQUEST);
    assertThat(noNote.at("/error/code").asText()).isEqualTo("VALIDATION_ERROR");

    JsonNode resolved =
        post(
            "/v1/admin/complaints/" + complaintId + "/resolve",
            Map.of("status", "RESOLVED", "resolution", "coached the expert"),
            staff,
            HttpStatus.OK);
    assertThat(resolved.at("/data/status").asText()).isEqualTo("RESOLVED");
    assertThat(resolved.at("/data/resolution").asText()).isEqualTo("coached the expert");
    assertThat(resolved.at("/data/resolved_at").isNull()).isFalse();

    // A closed complaint is not reopened by a second resolution.
    JsonNode again =
        post(
            "/v1/admin/complaints/" + complaintId + "/resolve",
            Map.of("status", "RESOLVED", "resolution", "again"),
            staff,
            HttpStatus.BAD_REQUEST);
    assertThat(again.at("/error/code").asText()).isEqualTo("INVALID_STATE_TRANSITION");
  }
}
