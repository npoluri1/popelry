package com.popelry.platform.analytics.service;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.time.Instant;
import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * The operations snapshot behind {@code GET /v1/admin/analytics/overview}.
 *
 * <p>Every number is read straight from the tables that own it, so the dashboard is an aggregate of
 * the same rows the rest of the system runs on rather than a parallel set of counters. Supply is
 * {@code experts}, demand is {@code ai_sessions} (the audit record of every intake), and the
 * operations half is {@code bookings}, {@code payments}, {@code provider_events} and {@code
 * complaints}.
 *
 * <p>Deliberately read-only and never a live-appended number: there is no mobile/web ingest here,
 * so this is a point-in-time report, not a stream. The mobile and web clients capture demand
 * signals on the device; the backend's equivalent is the intake session, which is what this
 * endpoint counts.
 */
@Service
public class AdminAnalyticsService {

  private final JdbcTemplate jdbc;

  public AdminAnalyticsService(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  public Overview overview() {
    return new Overview(Instant.now(), supply(), demand(), ops());
  }

  private Supply supply() {
    Totals totals =
        jdbc.queryForObject(
            "SELECT"
                + "  COUNT(*),"
                + "  COUNT(*) FILTER (WHERE status = 'ACTIVE'),"
                + "  COUNT(*) FILTER (WHERE status = 'ACTIVE' AND is_available_now),"
                + "  COUNT(*) FILTER (WHERE verification_status = 'VERIFIED'),"
                + "  COUNT(*) FILTER (WHERE verification_status = 'PENDING')"
                + " FROM experts",
            (rs, rowNum) ->
                new Totals(rs.getInt(1), rs.getInt(2), rs.getInt(3), rs.getInt(4), rs.getInt(5)));

    List<CountrySupply> byCountry =
        jdbc.query(
            "SELECT country_code,"
                + "  COUNT(*) AS total,"
                + "  COUNT(*) FILTER (WHERE status = 'ACTIVE') AS active,"
                + "  COUNT(*) FILTER (WHERE status = 'ACTIVE' AND is_available_now) AS available_now"
                + " FROM experts GROUP BY country_code ORDER BY total DESC",
            (rs, rowNum) ->
                new CountrySupply(
                    rs.getString("country_code"),
                    rs.getInt("total"),
                    rs.getInt("active"),
                    rs.getInt("available_now")));

    return new Supply(
        totals.expertsTotal(),
        totals.expertsActive(),
        totals.expertsAvailableNow(),
        totals.expertsVerified(),
        totals.expertsPendingVerification(),
        byCountry);
  }

  private Demand demand() {
    DemandTotals totals =
        jdbc.queryForObject(
            "SELECT"
                + "  COUNT(*),"
                + "  COUNT(*) FILTER (WHERE urgency = 'EMERGENCY'),"
                + "  COUNT(*) FILTER (WHERE category_id IS NULL),"
                + "  COUNT(*) FILTER (WHERE safety_flags <> '{}'::jsonb),"
                + "  COALESCE(SUM(cost_minor), 0),"
                + "  percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms),"
                + "  percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms)"
                + " FROM ai_sessions",
            (rs, rowNum) ->
                new DemandTotals(
                    rs.getInt(1),
                    rs.getInt(2),
                    rs.getInt(3),
                    rs.getInt(4),
                    rs.getLong(5),
                    (Double) rs.getObject(6),
                    (Double) rs.getObject(7)));

    List<ActionCount> byAction =
        jdbc.query(
            "SELECT COALESCE(recommended_action, 'NONE') AS action, COUNT(*) AS count"
                + " FROM ai_sessions GROUP BY 1 ORDER BY count DESC, action ASC",
            (rs, rowNum) -> new ActionCount(rs.getString("action"), rs.getInt("count")));

    List<CountryCount> byCountry =
        jdbc.query(
            "SELECT detected_country AS country_code, COUNT(*) AS count FROM ai_sessions"
                + " WHERE detected_country IS NOT NULL GROUP BY 1 ORDER BY count DESC",
            (rs, rowNum) -> new CountryCount(rs.getString("country_code"), rs.getInt("count")));

    List<CategoryCount> byCategory =
        jdbc.query(
            "SELECT c.key AS category_key, COUNT(*) AS count FROM ai_sessions s"
                + " LEFT JOIN categories c ON c.id = s.category_id"
                + " GROUP BY c.key ORDER BY count DESC, category_key ASC",
            (rs, rowNum) -> new CategoryCount(rs.getString("category_key"), rs.getInt("count")));

    // A contiguous 30-day series so an empty database renders as a flat zero line, not a missing
    // one. A chart whose line disappears when no requests arrive would read as a system outage.
    List<DailyCount> trendDaily =
        jdbc.query(
            "SELECT d::date AS day, COUNT(s.id) AS count FROM"
                + " generate_series((CURRENT_DATE - INTERVAL '29 days')::date, CURRENT_DATE,"
                + "   INTERVAL '1 day') AS d"
                + " LEFT JOIN ai_sessions s ON s.created_at::date = d::date"
                + " GROUP BY d::date ORDER BY d::date ASC",
            (rs, rowNum) -> new DailyCount(rs.getDate("day").toString(), rs.getInt("count")));

    return new Demand(
        totals.requestsTotal(),
        totals.requestsEmergency(),
        totals.requestsUnclassified(),
        totals.requestsWithSafetyFlags(),
        totals.costTotalMinor(),
        totals.latencyP50Ms(),
        totals.latencyP95Ms(),
        byAction,
        byCountry,
        byCategory,
        trendDaily);
  }

  private Ops ops() {
    Bookings bookings =
        jdbc.queryForObject(
            "SELECT COUNT(*),"
                + "  COUNT(*) FILTER (WHERE state IN ('PAID','CONFIRMED','IN_PROGRESS','COMPLETED','REVIEWED')),"
                + "  COUNT(*) FILTER (WHERE state = 'CANCELLED')"
                + " FROM bookings",
            (rs, rowNum) -> new Bookings(rs.getInt(1), rs.getInt(2), rs.getInt(3)));

    Payments payments =
        jdbc.queryForObject(
            "SELECT COUNT(*) FILTER (WHERE status = 'CAPTURED'),"
                + "  COALESCE(SUM(amount_minor) FILTER (WHERE status = 'CAPTURED'), 0),"
                + "  COUNT(*) FILTER (WHERE status = 'FAILED')"
                + " FROM payments",
            (rs, rowNum) -> new Payments(rs.getInt(1), rs.getLong(2), rs.getInt(3)));

    int queue =
        jdbc.queryForObject(
            "SELECT COUNT(*) FROM provider_events WHERE status IN ('FAILED','DEAD_LETTERED')",
            Integer.class);
    int openComplaints =
        jdbc.queryForObject(
            "SELECT COUNT(*) FROM complaints WHERE status IN ('OPEN','INVESTIGATING','ESCALATED')",
            Integer.class);
    int users = jdbc.queryForObject("SELECT COUNT(*) FROM users", Integer.class);

    return new Ops(
        bookings.total(),
        bookings.active(),
        bookings.cancelled(),
        payments.captured(),
        payments.capturedMinor(),
        payments.failed(),
        queue,
        openComplaints,
        users);
  }

  // ------------------------------------------------------------------ views

  public record Overview(
      @JsonProperty("generated_at") Instant generatedAt, Supply supply, Demand demand, Ops ops) {}

  public record Supply(
      @JsonProperty("experts_total") int expertsTotal,
      @JsonProperty("experts_active") int expertsActive,
      @JsonProperty("experts_available_now") int expertsAvailableNow,
      @JsonProperty("experts_verified") int expertsVerified,
      @JsonProperty("experts_pending_verification") int expertsPendingVerification,
      @JsonProperty("by_country") List<CountrySupply> byCountry) {}

  public record CountrySupply(
      @JsonProperty("country_code") String countryCode,
      int total,
      int active,
      @JsonProperty("available_now") int availableNow) {}

  public record Demand(
      @JsonProperty("requests_total") int requestsTotal,
      @JsonProperty("requests_emergency") int requestsEmergency,
      @JsonProperty("requests_unclassified") int requestsUnclassified,
      @JsonProperty("requests_with_safety_flags") int requestsWithSafetyFlags,
      @JsonProperty("cost_total_minor") long costTotalMinor,
      @JsonProperty("latency_p50_ms") Double latencyP50Ms,
      @JsonProperty("latency_p95_ms") Double latencyP95Ms,
      @JsonProperty("by_action") List<ActionCount> byAction,
      @JsonProperty("by_country") List<CountryCount> byCountry,
      @JsonProperty("by_category") List<CategoryCount> byCategory,
      @JsonProperty("trend_daily") List<DailyCount> trendDaily) {}

  public record ActionCount(String action, int count) {}

  public record CountryCount(@JsonProperty("country_code") String countryCode, int count) {}

  public record CategoryCount(@JsonProperty("category_key") String categoryKey, int count) {}

  public record DailyCount(String date, int count) {}

  public record Ops(
      @JsonProperty("bookings_total") int bookingsTotal,
      @JsonProperty("bookings_active") int bookingsActive,
      @JsonProperty("bookings_cancelled") int bookingsCancelled,
      @JsonProperty("payments_captured") int paymentsCaptured,
      @JsonProperty("payments_captured_minor") long paymentsCapturedMinor,
      @JsonProperty("payments_failed") int paymentsFailed,
      @JsonProperty("provider_events_queued") int providerEventsQueued,
      @JsonProperty("complaints_open") int complaintsOpen,
      @JsonProperty("users_total") int usersTotal) {}

  // ------------------------------------------------------------------ rows

  private record Totals(
      int expertsTotal,
      int expertsActive,
      int expertsAvailableNow,
      int expertsVerified,
      int expertsPendingVerification) {}

  private record DemandTotals(
      int requestsTotal,
      int requestsEmergency,
      int requestsUnclassified,
      int requestsWithSafetyFlags,
      long costTotalMinor,
      Double latencyP50Ms,
      Double latencyP95Ms) {}

  private record Bookings(int total, int active, int cancelled) {}

  private record Payments(int captured, long capturedMinor, int failed) {}
}
