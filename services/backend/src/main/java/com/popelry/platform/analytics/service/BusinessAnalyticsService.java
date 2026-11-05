package com.popelry.platform.analytics.service;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.popelry.platform.ledger.domain.LedgerAccount;
import com.popelry.platform.ledger.service.LedgerPostingRepository;
import java.time.Instant;
import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * The business half of the operations dashboard — Stage 8, item D5.
 *
 * <p>Money is split along the rule that matters: <b>captured volume</b> comes from {@code payments}
 * (what providers actually took), while <b>balances</b> come from the ledger through {@link
 * LedgerPostingRepository}, never from summing the payments table. A dashboard that re-derived
 * balances from {@code payments} would be a second, disagreeable source of truth for the one number
 * that must have exactly one (rule 2).
 *
 * <p>The rest are behavioural counts: conversion from created to paid, new users, review volume and
 * average rating, and bookings by category — each read from the table that owns it.
 */
@Service
public class BusinessAnalyticsService {

  private final JdbcTemplate jdbc;
  private final LedgerPostingRepository ledger;

  public BusinessAnalyticsService(JdbcTemplate jdbc, LedgerPostingRepository ledger) {
    this.jdbc = jdbc;
    this.ledger = ledger;
  }

  public BusinessSnapshot business(String currency) {
    String unit = (currency == null || currency.isBlank()) ? "INR" : currency.trim().toUpperCase();
    return new BusinessSnapshot(
        Instant.now(),
        unit,
        capturedVolume(),
        refunds(),
        balances(unit),
        conversion(),
        users(),
        reviews(),
        bookingsByCategory());
  }

  private List<MoneyByCurrency> capturedVolume() {
    return jdbc.query(
        "SELECT currency, COUNT(*) AS count, COALESCE(SUM(amount_minor), 0) AS amount,"
            + " COALESCE(SUM(platform_fee_minor), 0) AS platform_fee,"
            + " COALESCE(SUM(expert_earning_minor), 0) AS expert_earning"
            + " FROM payments WHERE status IN ('CAPTURED','PARTIALLY_REFUNDED')"
            + " GROUP BY currency ORDER BY amount DESC",
        (rs, rowNum) ->
            new MoneyByCurrency(
                rs.getString("currency"),
                rs.getInt("count"),
                rs.getLong("amount"),
                rs.getLong("platform_fee"),
                rs.getLong("expert_earning")));
  }

  private List<MoneyByCurrency> refunds() {
    return jdbc.query(
        "SELECT currency, COUNT(*) AS count, COALESCE(SUM(amount_minor), 0) AS amount,"
            + " 0 AS platform_fee, 0 AS expert_earning"
            + " FROM refunds GROUP BY currency ORDER BY amount DESC",
        (rs, rowNum) ->
            new MoneyByCurrency(
                rs.getString("currency"),
                rs.getInt("count"),
                rs.getLong("amount"),
                rs.getLong("platform_fee"),
                rs.getLong("expert_earning")));
  }

  /** Ledger-derived balances. Never summed from payments. */
  private Balances balances(String currency) {
    return new Balances(
        currency,
        ledger.signedBalance(LedgerAccount.PLATFORM_REVENUE, currency),
        ledger.signedBalance(LedgerAccount.EXPERT_PAYABLE, currency),
        ledger.signedBalance(LedgerAccount.CUSTOMER_PAYABLE, currency));
  }

  private Conversion conversion() {
    Integer created = jdbc.queryForObject("SELECT COUNT(*) FROM bookings", Integer.class);
    Integer active =
        jdbc.queryForObject(
            "SELECT COUNT(*) FROM bookings WHERE state IN"
                + " ('PAID','CONFIRMED','IN_PROGRESS','COMPLETED','REVIEWED')",
            Integer.class);
    Integer paid =
        jdbc.queryForObject(
            "SELECT COUNT(*) FROM payments WHERE status IN ('CAPTURED','PARTIALLY_REFUNDED')",
            Integer.class);
    Integer captured = paid == null ? 0 : paid;
    Integer total = created == null ? 0 : created;
    double rate = total == 0 ? 0.0 : Math.round((captured * 10000.0 / total)) / 100.0;
    return new Conversion(total, active == null ? 0 : active, captured, rate);
  }

  private Users users() {
    Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM users", Integer.class);
    Integer week =
        jdbc.queryForObject(
            "SELECT COUNT(*) FROM users WHERE created_at >= now() - INTERVAL '7 days'",
            Integer.class);
    return new Users(total == null ? 0 : total, week == null ? 0 : week);
  }

  private Reviews reviews() {
    return jdbc.queryForObject(
        "SELECT COUNT(*), COALESCE(ROUND(AVG(overall_rating)::numeric, 2), 0) FROM reviews"
            + " WHERE hidden = FALSE",
        (rs, rowNum) -> new Reviews(rs.getInt(1), rs.getDouble(2)));
  }

  private List<CategoryBookings> bookingsByCategory() {
    return jdbc.query(
        "SELECT COALESCE(c.key, 'UNCLASSIFIED') AS category_key, COUNT(*) AS count"
            + " FROM bookings b LEFT JOIN categories c ON c.id = b.category_id"
            + " GROUP BY 1 ORDER BY count DESC, category_key ASC",
        (rs, rowNum) -> new CategoryBookings(rs.getString("category_key"), rs.getInt("count")));
  }

  // ------------------------------------------------------------------ views

  public record BusinessSnapshot(
      @JsonProperty("generated_at") Instant generatedAt,
      String currency,
      @JsonProperty("captured_volume") List<MoneyByCurrency> capturedVolume,
      List<MoneyByCurrency> refunds,
      Balances balances,
      Conversion conversion,
      Users users,
      Reviews reviews,
      @JsonProperty("bookings_by_category") List<CategoryBookings> bookingsByCategory) {}

  public record MoneyByCurrency(
      String currency,
      int count,
      @JsonProperty("amount_minor") long amountMinor,
      @JsonProperty("platform_fee_minor") long platformFeeMinor,
      @JsonProperty("expert_earning_minor") long expertEarningMinor) {}

  public record Balances(
      String currency,
      @JsonProperty("platform_revenue_minor") long platformRevenueMinor,
      @JsonProperty("expert_payable_minor") long expertPayableMinor,
      @JsonProperty("customer_payable_minor") long customerPayableMinor) {}

  public record Conversion(
      @JsonProperty("bookings_total") int bookingsTotal,
      @JsonProperty("bookings_active") int bookingsActive,
      @JsonProperty("payments_captured") int paymentsCaptured,
      @JsonProperty("paid_rate_percent") double paidRatePercent) {}

  public record Users(
      @JsonProperty("users_total") int usersTotal, @JsonProperty("users_new_7d") int usersNew7d) {}

  public record Reviews(
      @JsonProperty("reviews_total") int reviewsTotal,
      @JsonProperty("rating_avg") double ratingAvg) {}

  public record CategoryBookings(@JsonProperty("category_key") String categoryKey, int count) {}
}
