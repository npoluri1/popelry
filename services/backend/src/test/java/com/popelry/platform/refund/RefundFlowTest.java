package com.popelry.platform.refund;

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
 * Stage 8, item D3 — customer-initiated refunds.
 *
 * <p>The customer never touches the ledger: they file a request, staff decide, and approval routes
 * through the Stage 5 refund operation. The negative assertions carry the weight — a duplicate open
 * request is refused, a non-staff caller cannot reach the queue, and once the booking is refunded
 * the review-after-refund guard (item D2) rejects a review with its own code.
 */
class RefundFlowTest extends BookingFixtures {

  @Test
  @DisplayName("a customer files, staff approve, the money reverses, and review is then blocked")
  void refundRequestLifecycle() {
    Registered expert = publishExpert("IN", 2500L);
    Registered customer = register("IN", "en");
    UUID bookingId = completedBooking(customer, expert, expertIdOf(expert.accessToken()));

    JsonNode filed =
        post(
            "/v1/bookings/" + bookingId + "/refund-requests",
            Map.of("reason", "SERVICE_DISPUTE", "description", "the session did not deliver"),
            customer.accessToken(),
            HttpStatus.CREATED);
    UUID requestId = UUID.fromString(filed.at("/data/id").asText());
    assertThat(filed.at("/data/state").asText()).isEqualTo("PENDING");
    assertThat(filed.at("/data/eligibility").asText()).isEqualTo("ELIGIBLE");
    assertThat(filed.at("/data/amount_minor").asLong()).isEqualTo(2500L);

    // A second open request for the same money is refused.
    JsonNode duplicate =
        post(
            "/v1/bookings/" + bookingId + "/refund-requests",
            Map.of("reason", "SERVICE_DISPUTE"),
            customer.accessToken(),
            HttpStatus.CONFLICT);
    assertThat(duplicate.at("/error/code").asText()).isEqualTo("DUPLICATE_REQUEST");

    // The customer can see their own request but cannot reach the staff queue.
    JsonNode mine = get("/v1/refunds/mine", customer.accessToken(), HttpStatus.OK);
    assertThat(mine.at("/data").get(0).path("id").asText()).isEqualTo(requestId.toString());
    JsonNode forbiddenQueue =
        get("/v1/admin/refund-requests", customer.accessToken(), HttpStatus.FORBIDDEN);
    assertThat(forbiddenQueue.at("/error/code").asText()).isEqualTo("FORBIDDEN");

    // Staff queue sees it, then approves.
    Registered ops = register("IN", "en");
    String staff = devToken(List.of("SUPPORT"), "IN", ops.userId());
    JsonNode queue = get("/v1/admin/refund-requests?state=PENDING", staff, HttpStatus.OK);
    assertThat(queue.at("/data").findValuesAsText("id")).contains(requestId.toString());

    JsonNode decided =
        post(
            "/v1/admin/refund-requests/" + requestId + "/decision",
            Map.of("approve", true, "notes", "verified against the transcript"),
            staff,
            HttpStatus.OK);
    assertThat(decided.at("/data/state").asText()).isEqualTo("APPROVED");
    assertThat(decided.at("/data/refund_id").isNull()).isFalse();
    assertThat(decided.at("/data/decided_at").isNull()).isFalse();

    // The refund posted: the booking is REFUNDED.
    JsonNode booking = get("/v1/bookings/" + bookingId, customer.accessToken(), HttpStatus.OK);
    assertThat(booking.at("/data/state").asText()).isEqualTo("REFUNDED");

    // And the review-after-refund guard refuses a review with its own code (item D2).
    JsonNode review =
        post(
            "/v1/bookings/" + bookingId + "/review",
            Map.of(
                "expertise_rating", 1,
                "communication_rating", 1,
                "punctuality_rating", 1,
                "value_rating", 1,
                "overall_rating", 1),
            customer.accessToken(),
            HttpStatus.BAD_REQUEST);
    assertThat(review.at("/error/code").asText()).isEqualTo("VALIDATION_ERROR");
    assertThat(review.at("/error/message").asText()).contains("refunded");

    // A second decision on a decided request is refused.
    JsonNode again =
        post(
            "/v1/admin/refund-requests/" + requestId + "/decision",
            Map.of("approve", true),
            staff,
            HttpStatus.BAD_REQUEST);
    assertThat(again.at("/error/code").asText()).isEqualTo("INVALID_STATE_TRANSITION");
  }

  @Test
  @DisplayName("a stranger cannot request a refund on someone else's booking")
  void onlyTheCustomerCanRequest() {
    Registered expert = publishExpert("IN", 2000L);
    Registered customer = register("IN", "en");
    UUID bookingId = completedBooking(customer, expert, expertIdOf(expert.accessToken()));

    Registered stranger = register("IN", "en");
    JsonNode refused =
        post(
            "/v1/bookings/" + bookingId + "/refund-requests",
            Map.of("reason", "SERVICE_DISPUTE"),
            stranger.accessToken(),
            HttpStatus.FORBIDDEN);
    assertThat(refused.at("/error/code").asText()).isEqualTo("FORBIDDEN");
  }
}
