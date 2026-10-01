package com.popelry.platform.review;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.popelry.platform.support.ApiTestSupport.Registered;
import com.popelry.platform.support.BookingFixtures;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * Stage 8, item D1 — a CRITICAL complaint suspends the expert and pages on-call.
 *
 * <p>Asserted against the database, not just the response: the point of the feature is that the
 * expert is actually stopped, and a flag in a response body is not that. A MEDIUM complaint is the
 * control — it must leave the expert alone.
 */
class ComplaintEscalationTest extends BookingFixtures {

  @Autowired JdbcTemplate jdbc;

  @Test
  @DisplayName("a CRITICAL complaint suspends the expert and emits a page")
  void criticalComplaintSuspendsAndPages() {
    Registered expert = publishExpert("IN", 2500L);
    UUID expertId = expertIdOf(expert.accessToken());
    Registered customer = register("IN", "en");
    UUID bookingId = completedBooking(customer, expert, expertId);

    assertThat(expertStatus(expertId)).isEqualTo("ACTIVE");

    JsonNode complaint =
        post(
            "/v1/complaints",
            Map.of(
                "booking_id", bookingId.toString(),
                "category", "HARASSMENT",
                "severity", "CRITICAL",
                "description", "abusive messages during the session"),
            customer.accessToken(),
            HttpStatus.CREATED);

    assertThat(complaint.at("/data/status").asText()).isEqualTo("ESCALATED");
    assertThat(complaint.at("/data/expert_suspended").asBoolean()).isTrue();
    assertThat(complaint.at("/data/paged").asBoolean()).isTrue();
    // The expert is actually stopped, not merely flagged.
    assertThat(expertStatus(expertId)).isEqualTo("SUSPENDED");
  }

  @Test
  @DisplayName("a MEDIUM complaint does not suspend the expert")
  void mediumComplaintLeavesTheExpertActive() {
    Registered expert = publishExpert("IN", 2500L);
    UUID expertId = expertIdOf(expert.accessToken());
    Registered customer = register("IN", "en");
    UUID bookingId = completedBooking(customer, expert, expertId);

    JsonNode complaint =
        post(
            "/v1/complaints",
            Map.of(
                "booking_id", bookingId.toString(),
                "category", "QUALITY",
                "severity", "MEDIUM",
                "description", "the advice was generic"),
            customer.accessToken(),
            HttpStatus.CREATED);

    assertThat(complaint.at("/data/status").asText()).isEqualTo("OPEN");
    assertThat(complaint.at("/data/expert_suspended").asBoolean()).isFalse();
    assertThat(expertStatus(expertId)).isEqualTo("ACTIVE");
  }

  private String expertStatus(UUID expertId) {
    return jdbc.queryForObject(
        "SELECT status FROM experts WHERE id = ?", String.class, expertId);
  }
}
