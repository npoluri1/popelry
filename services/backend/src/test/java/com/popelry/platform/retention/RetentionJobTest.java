package com.popelry.platform.retention;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.popelry.platform.support.BookingFixtures;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * Stage 9, item E1 — the retention job actually removes past-retention data.
 *
 * <p>Assertions are against the database, not a response body, because the failure that matters is
 * a report claiming a row was removed while the row is still there. Three claims:
 *
 * <ul>
 *   <li>a message past its period is anonymised, not merely counted;
 *   <li>the same message survives while a complaint against its booking is open;
 *   <li>money, audit and consent rows are never touched.
 * </ul>
 *
 * <p>Everything the sweep touches here is backdated 400 days by the test itself, so a sweep cannot
 * reach rows another suite in this shared database created — which is what makes running the real
 * job, rather than a stub, safe to do in a suite.
 */
class RetentionJobTest extends BookingFixtures {

  @Autowired JdbcTemplate jdbc;
  @Autowired RetentionService retention;

  @Test
  @DisplayName("a message past its retention period is anonymised and its body is gone")
  void expiredMessageIsAnonymised() {
    UUID consultationId = completedConsultation();
    UUID messageId = insertMessage(consultationId, "my card number is 4111 1111 1111 1111");
    backdateMessage(messageId, 400);
    assertThat(messageBody(messageId)).isNotBlank();

    RetentionService.RetentionRun run = retention.run(Instant.now(), null, "SYSTEM", true);

    assertThat(run.executed()).isTrue();
    assertThat(affected(run, "MESSAGES")).isPositive();
    assertThat(messageBody(messageId)).isNull();
    // The row survives so a transcript still reads in sequence; only the content expires.
    assertThat(rowExists("messages", messageId)).isTrue();
  }

  @Test
  @DisplayName("a message backing an open complaint is preserved even past its period")
  void disputedContentSurvives() {
    var expert = publishExpert("IN", 2500L);
    UUID expertId = expertIdOf(expert.accessToken());
    var customer = register("IN", "en");
    UUID bookingId = completedBooking(customer, expert, expertId);
    UUID messageId = insertMessage(consultationFor(bookingId), "the transcript the case turns on");
    backdateMessage(messageId, 400);

    post(
        "/v1/complaints",
        Map.of(
            "booking_id", bookingId.toString(),
            "category", "QUALITY",
            "severity", "HIGH",
            "description", "still under investigation"),
        customer.accessToken(),
        HttpStatus.CREATED);

    retention.run(Instant.now(), null, "SYSTEM", true);

    assertThat(messageBody(messageId))
        .as("evidence for an open complaint must outlive the retention clock")
        .isEqualTo("the transcript the case turns on");
  }

  @Test
  @DisplayName("legal-hold datasets are reported as kept and are never swept")
  void legalHoldDatasetsAreKept() {
    var expert = publishExpert("IN", 2500L);
    UUID expertId = expertIdOf(expert.accessToken());
    var customer = register("IN", "en");
    completedBooking(customer, expert, expertId);

    long ledgerBefore = count("ledger_entries");
    long auditBefore = count("audit_logs");
    long consentBefore = count("consents");
    assertThat(ledgerBefore).isPositive();
    assertThat(auditBefore).isPositive();

    RetentionService.RetentionReport report = retention.report(Instant.now());

    for (String held : List.of("LEDGER_ENTRIES", "PAYMENTS", "REFUNDS", "AUDIT_LOGS", "CONSENTS")) {
      RetentionService.DatasetReport row = reportRow(report, held);
      assertThat(row).as("%s must appear in the report", held).isNotNull();
      assertThat(row.action()).as("%s action", held).isEqualTo(RetentionAction.RETAIN);
      assertThat(row.rowsDue()).as("%s rows swept", held).isZero();
      assertThat(row.dueBefore()).as("%s has no cutoff — it is never due", held).isNull();
    }

    retention.run(Instant.now(), null, "SYSTEM", true);

    assertThat(count("ledger_entries")).isEqualTo(ledgerBefore);
    assertThat(count("consents")).isEqualTo(consentBefore);
    // audit_logs is append-only, so a sweep can only ever add to it.
    assertThat(count("audit_logs")).isGreaterThanOrEqualTo(auditBefore);
  }

  @Test
  @DisplayName("a retention sweep writes an audit row of its own")
  void sweepIsAudited() {
    // Measured as a delta, not as an absolute zero.
    //
    // This used to assert that no RETENTION_SWEEP row existed at all, on the reasoning that the
    // scheduler does not run in a test profile. That assertion is about the *database*, not about
    // this method, and every other test in this class calls run(force=true) against the same shared
    // schema — so the precondition was false by the time it was read, on the second test of the
    // class and on every re-run against an existing database. It failed with 7.
    //
    // What is actually worth asserting is the claim under test: one sweep leaves exactly one audit
    // row. Counting before and after is immune to whatever else has run.
    long before = sweepAuditRows();

    retention.run(Instant.now(), null, "SYSTEM", true);

    assertThat(sweepAuditRows()).as("exactly one audit row per sweep").isEqualTo(before + 1);
  }

  private long sweepAuditRows() {
    return count("audit_logs", " WHERE action = 'RETENTION_SWEEP'");
  }

  @Test
  @DisplayName("the dry run reports what is due and removes nothing")
  void dryRunTouchesNothing() {
    UUID messageId = insertMessage(completedConsultation(), "still here");
    backdateMessage(messageId, 400);

    RetentionService.RetentionRun run = retention.run(Instant.now(), null, "SYSTEM", false);

    assertThat(run.executed()).isFalse();
    assertThat(run.rowsAffected()).isZero();
    assertThat(due(run, "MESSAGES")).isPositive();
    assertThat(messageBody(messageId)).isEqualTo("still here");
  }

  @Test
  @DisplayName("the report exposes every dataset's policy, period and rationale to staff")
  void reportIsReadable() {
    String compliance = devToken(List.of("COMPLIANCE"), "IN");
    JsonNode report = get("/v1/admin/retention/report", compliance, HttpStatus.OK);

    assertThat(report.at("/data/dry_run").asBoolean()).isTrue();
    assertThat(report.at("/data/datasets").size()).isEqualTo(RetentionDataset.values().length);

    JsonNode messages = jsonNode(report.at("/data/datasets"), "MESSAGES");
    assertThat(messages.get("period_days").asLong()).isEqualTo(365);
    assertThat(messages.get("action").asText()).isEqualTo("ANONYMISE");
    assertThat(messages.get("rationale").asText()).isNotBlank();
  }

  @Test
  @DisplayName("the staff endpoint defaults to a dry run; deleting needs force")
  void staffRunDefaultsToDryRun() {
    String compliance = devToken(List.of("COMPLIANCE"), "IN");

    JsonNode dry = post("/v1/admin/retention/run", Map.of(), compliance, HttpStatus.OK);
    assertThat(dry.at("/data/executed").asBoolean()).isFalse();
    assertThat(dry.at("/data/rows_affected").asInt()).isZero();

    JsonNode forced =
        post("/v1/admin/retention/run", Map.of("force", true), compliance, HttpStatus.OK);
    assertThat(forced.at("/data/executed").asBoolean()).isTrue();
  }

  @Test
  @DisplayName("a customer can neither read the report nor run a sweep")
  void retentionIsStaffOnly() {
    var customer = register("IN", "en");

    get("/v1/admin/retention/report", customer.accessToken(), HttpStatus.FORBIDDEN);
    post(
        "/v1/admin/retention/run",
        Map.of("force", true),
        customer.accessToken(),
        HttpStatus.FORBIDDEN);
  }

  @Test
  @DisplayName("expired OTP challenges and login attempts are deleted outright, not anonymised")
  void shortLivedArtefactsAreDeleted() {
    Instant now = Instant.now();
    Instant longAgo = now.minus(200, ChronoUnit.DAYS);
    String phone = "+9100000" + uniqueSuffix().substring(0, 4);

    jdbc.update(
        "INSERT INTO login_attempts (identifier_hash, country_code, successful, created_at)"
            + " VALUES (?, 'IN', false, ?)",
        "a".repeat(64),
        // Timestamp, not Instant. The PostgreSQL driver has no mapping for java.time.Instant and
        // refuses to guess a SQL type for it, so passing one here fails with "Can't infer the SQL
        // type to use for an instance of java.time.Instant" before the sweep is ever reached.
        Timestamp.from(longAgo));
    jdbc.update(
        "INSERT INTO otp_challenges (country_code, phone, purpose, code_hash, expires_at,"
            + " created_at) VALUES ('IN', ?, 'LOGIN', ?, ?, ?)",
        phone,
        "b".repeat(64),
        Timestamp.from(longAgo),
        Timestamp.from(longAgo));

    RetentionService.RetentionRun run = retention.run(now, null, "SYSTEM", true);

    assertThat(affected(run, "LOGIN_ATTEMPTS")).isPositive();
    assertThat(affected(run, "OTP_CHALLENGES")).isPositive();
    // The row itself is gone — a short-lived artefact has no value once it has expired.
    assertThat(count("otp_challenges", " WHERE phone = ?", phone)).isZero();
  }

  // ------------------------------------------------------------------ fixtures

  private UUID completedConsultation() {
    var expert = publishExpert("IN", 2500L);
    UUID expertId = expertIdOf(expert.accessToken());
    var customer = register("IN", "en");
    return consultationFor(completedBooking(customer, expert, expertId));
  }

  private UUID consultationFor(UUID bookingId) {
    return jdbc.queryForObject(
        "SELECT id FROM consultations WHERE booking_id = ?", UUID.class, bookingId);
  }

  private UUID insertMessage(UUID consultationId, String body) {
    UUID sender =
        jdbc.queryForObject(
            "SELECT b.customer_id FROM consultations c"
                + " JOIN bookings b ON b.id = c.booking_id WHERE c.id = ?",
            UUID.class,
            consultationId);
    return jdbc.queryForObject(
        "INSERT INTO messages (consultation_id, sender_id, message_type, body)"
            + " VALUES (?, ?, 'TEXT', ?) RETURNING id",
        UUID.class,
        consultationId,
        sender,
        body);
  }

  private void backdateMessage(UUID messageId, int days) {
    jdbc.update(
        "UPDATE messages SET created_at = created_at - make_interval(days => ?) WHERE id = ?",
        days,
        messageId);
  }

  private String messageBody(UUID messageId) {
    return jdbc.queryForObject("SELECT body FROM messages WHERE id = ?", String.class, messageId);
  }

  private boolean rowExists(String table, UUID id) {
    return count(table, " WHERE id = ?", id) > 0;
  }

  private long count(String table) {
    return count(table, "", new Object[0]);
  }

  private long count(String table, String where, Object... args) {
    Long value = jdbc.queryForObject("SELECT count(*) FROM " + table + where, Long.class, args);
    return value == null ? 0L : value;
  }

  // ------------------------------------------------------------------ readback

  private static RetentionService.DatasetReport reportRow(
      RetentionService.RetentionReport report, String dataset) {
    return report.datasets().stream()
        .filter(d -> d.dataset().equals(dataset))
        .findFirst()
        .orElse(null);
  }

  private static JsonNode jsonNode(JsonNode datasets, String dataset) {
    for (JsonNode node : datasets) {
      if (dataset.equals(node.path("dataset").asText())) {
        return node;
      }
    }
    return JsonNodeFactory.instance.objectNode();
  }

  private static long due(RetentionService.RetentionRun run, String dataset) {
    return run.datasets().stream()
        .filter(d -> d.dataset().equals(dataset))
        .mapToLong(RetentionService.DatasetRun::rowsDue)
        .findFirst()
        .orElseThrow();
  }

  private static long affected(RetentionService.RetentionRun run, String dataset) {
    return run.datasets().stream()
        .filter(d -> d.dataset().equals(dataset))
        .mapToLong(RetentionService.DatasetRun::rowsAffected)
        .findFirst()
        .orElseThrow();
  }
}
