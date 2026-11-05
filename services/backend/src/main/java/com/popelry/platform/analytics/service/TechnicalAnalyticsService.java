package com.popelry.platform.analytics.service;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.time.Instant;
import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * The technical half of the operations dashboard — Stage 8, item D4.
 *
 * <p>Answers "is the system healthy", as opposed to "is the business working" (which {@link
 * BusinessAnalyticsService} covers). Every number is a read of the table that owns it, so the
 * dashboard is an aggregate of the same rows the system runs on, not a parallel set of counters
 * that can drift. It is read-only; no query here writes.
 *
 * <p>The signals chosen are the ones an operator acts on: intake latency, the webhook queue (a
 * backlog there is money not yet reconciled), the booking/payment state distribution, complaint
 * pressure, and recent audit volume. Absent a request-log table, latency comes from {@code
 * ai_sessions}, which records every intake and its measured latency.
 */
@Service
public class TechnicalAnalyticsService {

  private final JdbcTemplate jdbc;

  public TechnicalAnalyticsService(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  public TechnicalSnapshot technical() {
    return new TechnicalSnapshot(
        Instant.now(),
        intake(),
        webhooks(),
        bookingsByState(),
        paymentsByStatus(),
        complaints(),
        audit());
  }

  private Intake intake() {
    return jdbc.queryForObject(
        "SELECT COUNT(*),"
            + " percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms),"
            + " percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms),"
            + " COALESCE(SUM(cost_minor), 0)"
            + " FROM ai_sessions",
        (rs, rowNum) ->
            new Intake(
                rs.getInt(1), (Double) rs.getObject(2), (Double) rs.getObject(3), rs.getLong(4)));
  }

  private Webhooks webhooks() {
    List<StatusCount> byStatus =
        jdbc.query(
            "SELECT status, COUNT(*) AS count FROM provider_events GROUP BY status"
                + " ORDER BY count DESC, status ASC",
            (rs, rowNum) -> new StatusCount(rs.getString("status"), rs.getInt("count")));
    Integer backlog =
        jdbc.queryForObject(
            "SELECT COUNT(*) FROM provider_events WHERE status IN ('FAILED','DEAD_LETTERED')",
            Integer.class);
    return new Webhooks(byStatus, backlog == null ? 0 : backlog);
  }

  private List<StatusCount> bookingsByState() {
    return jdbc.query(
        "SELECT state AS status, COUNT(*) AS count FROM bookings GROUP BY state"
            + " ORDER BY count DESC, status ASC",
        (rs, rowNum) -> new StatusCount(rs.getString("status"), rs.getInt("count")));
  }

  private List<StatusCount> paymentsByStatus() {
    return jdbc.query(
        "SELECT status, COUNT(*) AS count FROM payments GROUP BY status"
            + " ORDER BY count DESC, status ASC",
        (rs, rowNum) -> new StatusCount(rs.getString("status"), rs.getInt("count")));
  }

  private List<StatusCount> complaints() {
    return jdbc.query(
        "SELECT severity || ':' || status AS status, COUNT(*) AS count FROM complaints"
            + " GROUP BY 1 ORDER BY count DESC, status ASC",
        (rs, rowNum) -> new StatusCount(rs.getString("status"), rs.getInt("count")));
  }

  private Audit audit() {
    Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM audit_logs", Integer.class);
    Integer day =
        jdbc.queryForObject(
            "SELECT COUNT(*) FROM audit_logs WHERE created_at >= now() - INTERVAL '1 day'",
            Integer.class);
    return new Audit(total == null ? 0 : total, day == null ? 0 : day);
  }

  // ------------------------------------------------------------------ views

  public record TechnicalSnapshot(
      @JsonProperty("generated_at") Instant generatedAt,
      Intake intake,
      Webhooks webhooks,
      @JsonProperty("bookings_by_state") List<StatusCount> bookingsByState,
      @JsonProperty("payments_by_status") List<StatusCount> paymentsByStatus,
      List<StatusCount> complaints,
      Audit audit) {}

  public record Intake(
      @JsonProperty("requests_total") int requestsTotal,
      @JsonProperty("latency_p50_ms") Double latencyP50Ms,
      @JsonProperty("latency_p95_ms") Double latencyP95Ms,
      @JsonProperty("cost_total_minor") long costTotalMinor) {}

  public record Webhooks(List<StatusCount> byStatus, int backlog) {}

  public record StatusCount(String status, int count) {}

  public record Audit(
      @JsonProperty("events_total") int eventsTotal,
      @JsonProperty("events_last_24h") int eventsLast24h) {}
}
