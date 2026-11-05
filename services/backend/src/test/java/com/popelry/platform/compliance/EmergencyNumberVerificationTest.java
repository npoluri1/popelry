package com.popelry.platform.compliance;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.popelry.platform.support.ApiTestSupport;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * Stage 9, item E5 — per-country emergency numbers are validated against a maintained source.
 *
 * <p>The assertions carry the three properties that make the control real: the reference lives
 * outside the database (a row cannot agree with itself), a mismatch makes the row unverified
 * whatever it claimed before, and the surface is staff-only.
 */
class EmergencyNumberVerificationTest extends ApiTestSupport {

  @Autowired private JdbcTemplate jdbc;

  private static final String SELECT_IN =
      "SELECT emergency_numbers::text FROM country_config WHERE country_code = 'IN'";

  @Test
  @DisplayName("reconcile verifies every country the reference covers, and records its source")
  void reconcileVerifiesAgainstTheMaintainedSource() {
    String staff = devToken(List.of("COMPLIANCE"), "IN");

    JsonNode status = get("/v1/admin/emergency/status", staff, HttpStatus.OK);
    assertThat(status.at("/data/countries").asInt()).isGreaterThanOrEqualTo(2);
    assertThat(status.at("/data/referenceRevision").asText()).isNotBlank();

    // Both launch markets are covered by the reference, and their numbers agree with it.
    JsonNode statuses = status.at("/data/statuses");
    boolean foundIndia = false;
    boolean foundSingapore = false;
    for (JsonNode row : statuses) {
      String code = row.at("/countryCode").asText();
      if (code.equals("IN")) {
        foundIndia = true;
        assertThat(row.at("/coveredByReference").asBoolean()).isTrue();
        assertThat(row.at("/referenceNumbers/ambulance").asText()).isEqualTo("108");
        assertThat(row.at("/referenceSource").asText()).contains("EMERGENCY_NUMBERS.md");
      }
      if (code.equals("SG")) {
        foundSingapore = true;
        assertThat(row.at("/referenceNumbers/fire").asText()).isEqualTo("995");
      }
    }
    assertThat(foundIndia).as("the reference covers India").isTrue();
    assertThat(foundSingapore).as("the reference covers Singapore").isTrue();

    JsonNode reconciled = post("/v1/admin/emergency/reconcile", null, staff, HttpStatus.OK);
    assertThat(reconciled.at("/data/matching").asInt())
        .isEqualTo(reconciled.at("/data/countries").asInt());
    assertThat(reconciled.at("/data/verified").asInt())
        .isEqualTo(reconciled.at("/data/countries").asInt());

    for (JsonNode row : reconciled.at("/data/statuses")) {
      assertThat(row.at("/verified").asBoolean()).isTrue();
      assertThat(row.at("/verificationSource").asText()).contains("EMERGENCY_NUMBERS.md");
      assertThat(row.at("/verifiedBy").asText()).isNotBlank();
    }
  }

  @Test
  @DisplayName("a number that drifts from the reference becomes unverified, then recovers")
  void mismatchMarksTheRowUnverified() {
    String staff = devToken(List.of("ADMIN"), "IN");

    // Establish the verified state first, so the test proves it can be *lost*.
    post("/v1/admin/emergency/reconcile", null, staff, HttpStatus.OK);
    assertThat(jdbc.queryForObject(SELECT_IN, String.class)).contains("108");

    jdbc.update(
        "UPDATE country_config SET emergency_numbers ="
            + " '{\"police\":\"112\",\"fire\":\"101\",\"ambulance\":\"000\","
            + "\"women_helpline\":\"181\"}'::jsonb"
            + " WHERE country_code = 'IN'");
    try {
      // Status reports the disagreement without writing anything.
      JsonNode status = get("/v1/admin/emergency/status", staff, HttpStatus.OK);
      JsonNode india = findCountry(status, "IN");
      assertThat(india.at("/matchesReference").asBoolean()).isFalse();
      assertThat(india.at("/verified").asBoolean())
          .as("a mismatch must never read as a row that passed")
          .isFalse();

      // Reconcile withdraws the verification the row was still carrying.
      post("/v1/admin/emergency/reconcile", null, staff, HttpStatus.OK);
      Boolean verified =
          jdbc.queryForObject(
              "SELECT emergency_verified FROM country_config WHERE country_code = 'IN'",
              Boolean.class);
      assertThat(verified).isFalse();
    } finally {
      jdbc.update(
          "UPDATE country_config SET emergency_numbers ="
              + " '{\"police\":\"112\",\"fire\":\"101\",\"ambulance\":\"108\","
              + "\"women_helpline\":\"181\"}'::jsonb"
              + " WHERE country_code = 'IN'");
      post("/v1/admin/emergency/reconcile", null, staff, HttpStatus.OK);
    }
  }

  @Test
  @DisplayName("a customer cannot read or run the verification surface")
  void theSurfaceIsStaffOnly() {
    Registered customer = register("IN", "en");

    JsonNode refused =
        get("/v1/admin/emergency/status", customer.accessToken(), HttpStatus.FORBIDDEN);
    assertThat(refused.at("/error/code").asText()).isEqualTo("FORBIDDEN");

    JsonNode refusedWrite =
        post("/v1/admin/emergency/reconcile", null, customer.accessToken(), HttpStatus.FORBIDDEN);
    assertThat(refusedWrite.at("/error/code").asText()).isEqualTo("FORBIDDEN");
  }

  private static JsonNode findCountry(JsonNode report, String countryCode) {
    for (JsonNode row : report.at("/data/statuses")) {
      if (row.at("/countryCode").asText().equals(countryCode)) return row;
    }
    throw new AssertionError("country " + countryCode + " missing from the report");
  }
}
