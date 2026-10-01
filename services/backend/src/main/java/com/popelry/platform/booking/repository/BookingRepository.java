package com.popelry.platform.booking.repository;

import com.popelry.platform.booking.domain.BookingState;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

/**
 * Booking and consultation persistence.
 *
 * <p>{@code JdbcTemplate}, as with the rest of the codebase: the rows are wide and shallow, and a
 * JPA entity per table would add a second schema description that can drift from Flyway's.
 *
 * <p>Two properties are load-bearing:
 *
 * <ol>
 *   <li><b>State is written with a compare-and-set.</b> {@link #transition} updates {@code WHERE id
 *       = ? AND state = ?} and reports how many rows changed. Two concurrent requests racing the
 *       same transition is the ordinary case for a booking — an expert tapping "accept" twice — and
 *       a read-then-write would let both win. Zero rows updated means someone else moved it first,
 *       which the service turns into a 409 rather than a silent overwrite.
 *   <li><b>The catalogue is snapshotted, not referenced at read time.</b> {@code price_snapshot} is
 *       stored at creation because the category and price may change after the booking; a dispute
 *       has to be resolvable against the numbers that were actually agreed.
 * </ol>
 */
@Repository
public class BookingRepository {

  /**
   * The shared select. Joins {@code experts} for the owning user and the currency, because
   * authorization and display both need them and a second round trip per row would be N+1.
   */
  private static final String SELECT =
      "SELECT b.id, b.customer_id, b.expert_id, e.user_id AS expert_user_id, b.category_id,"
          + " b.subcategory_id, b.service_id, b.state, b.consultation_type,"
          + " b.pricing_model_applied, b.scheduled_start, b.scheduled_end, b.accepted_at,"
          + " b.started_at, b.ended_at, b.price_snapshot::text AS price_snapshot,"
          + " b.ai_session_id, b.idempotency_key, b.created_at, b.updated_at,"
          + " e.currency, e.country_code"
          + " FROM bookings b JOIN experts e ON e.id = b.expert_id";

  private final JdbcTemplate jdbc;

  public BookingRepository(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  public Optional<BookingRow> findById(UUID id) {
    return jdbc.query(SELECT + " WHERE b.id = ?", MAPPER, id).stream().findFirst();
  }

  /**
   * The idempotency lookup.
   *
   * <p>The unique index on {@code bookings.idempotency_key} is the real guard; this is the fast
   * path that turns a retry into the original booking instead of a constraint violation.
   */
  public Optional<BookingRow> findByIdempotencyKey(String idempotencyKey) {
    if (idempotencyKey == null || idempotencyKey.isBlank()) {
      return Optional.empty();
    }
    return jdbc.query(SELECT + " WHERE b.idempotency_key = ?", MAPPER, idempotencyKey).stream()
        .findFirst();
  }

  public List<BookingRow> listForCustomer(UUID customerId, String state, int limit) {
    return list("b.customer_id = ?", customerId, state, limit);
  }

  public List<BookingRow> listForExpertUser(UUID expertUserId, String state, int limit) {
    return list("e.user_id = ?", expertUserId, state, limit);
  }

  /**
   * Bookings that have sat in {@code state} since before {@code cutoff} — the expiry sweeper's
   * read. Bounded and oldest-first so a large backlog expires in creation order across sweeps
   * rather than arbitrarily.
   */
  public List<BookingRow> findByStateOlderThan(BookingState state, Instant cutoff, int limit) {
    return jdbc.query(
        SELECT + " WHERE b.state = ? AND b.created_at < ? ORDER BY b.created_at ASC LIMIT ?",
        MAPPER,
        state.name(),
        java.sql.Timestamp.from(cutoff),
        Math.max(1, Math.min(limit, 500)));
  }

  private List<BookingRow> list(String filterColumn, UUID owner, String state, int limit) {
    StringBuilder sql = new StringBuilder(SELECT).append(" WHERE ").append(filterColumn);
    List<Object> args = new ArrayList<>();
    args.add(owner);
    if (state != null && !state.isBlank()) {
      sql.append(" AND b.state = ?");
      args.add(state.trim().toUpperCase(java.util.Locale.ROOT));
    }
    sql.append(" ORDER BY b.created_at DESC LIMIT ?");
    args.add(Math.max(1, Math.min(limit, 100)));
    return jdbc.query(sql.toString(), MAPPER, args.toArray());
  }

  /** Inserts the booking in {@code CREATED} and returns its id. */
  public UUID insert(
      UUID customerId,
      UUID expertId,
      UUID categoryId,
      UUID subcategoryId,
      UUID serviceId,
      String consultationType,
      String pricingModelApplied,
      Instant scheduledStart,
      String priceSnapshotJson,
      UUID aiSessionId,
      String idempotencyKey) {
    UUID id = UUID.randomUUID();
    jdbc.update(
        "INSERT INTO bookings (id, customer_id, expert_id, category_id, subcategory_id, service_id,"
            + " state, consultation_type, pricing_model_applied, scheduled_start, price_snapshot,"
            + " ai_session_id, idempotency_key)"
            + " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS jsonb), ?, ?)",
        id,
        customerId,
        expertId,
        categoryId,
        subcategoryId,
        serviceId,
        BookingState.CREATED.name(),
        consultationType,
        pricingModelApplied,
        scheduledStart == null ? null : java.sql.Timestamp.from(scheduledStart),
        priceSnapshotJson,
        aiSessionId,
        idempotencyKey);
    return id;
  }

  /**
   * Moves the booking only if it is still in {@code from}.
   *
   * @return rows updated: {@code 1} on success, {@code 0} when another writer moved it first
   */
  public int transition(
      UUID id,
      BookingState from,
      BookingState to,
      Instant acceptedAt,
      Instant startedAt,
      Instant endedAt) {
    return jdbc.update(
        "UPDATE bookings SET state = ?,"
            + " accepted_at = COALESCE(?, accepted_at),"
            + " started_at = COALESCE(?, started_at),"
            + " ended_at = COALESCE(?, ended_at)"
            + " WHERE id = ? AND state = ?",
        to.name(),
        timestamp(acceptedAt),
        timestamp(startedAt),
        timestamp(endedAt),
        id,
        from.name());
  }

  // ------------------------------------------------------------- consultations

  public Optional<ConsultationRow> consultationFor(UUID bookingId) {
    return jdbc
        .query(
            "SELECT id, booking_id, channel, started_at_server, ended_at_server, metered_seconds,"
                + " ended_by FROM consultations WHERE booking_id = ?",
            (rs, rowNum) ->
                new ConsultationRow(
                    uuid(rs, "id"),
                    uuid(rs, "booking_id"),
                    rs.getString("channel"),
                    instant(rs, "started_at_server"),
                    instant(rs, "ended_at_server"),
                    rs.getLong("metered_seconds"),
                    rs.getString("ended_by")),
            bookingId)
        .stream()
        .findFirst();
  }

  /** Creates the consultation row. {@code started_at_server} is the billing authority. */
  public UUID insertConsultation(UUID bookingId, String channel, Instant startedAtServer) {
    UUID id = UUID.randomUUID();
    jdbc.update(
        "INSERT INTO consultations (id, booking_id, channel, started_at_server)"
            + " VALUES (?, ?, ?, ?)",
        id,
        bookingId,
        channel,
        timestamp(startedAtServer));
    return id;
  }

  /**
   * Closes the consultation.
   *
   * @param endedBy a short label ({@code CUSTOMER}, {@code EXPERT}, {@code SYSTEM}), matching the
   *     column's width — not a user id
   */
  public int endConsultation(
      UUID consultationId, Instant endedAtServer, long meteredSeconds, String endedBy) {
    return jdbc.update(
        "UPDATE consultations SET ended_at_server = ?, metered_seconds = ?, ended_by = ?"
            + " WHERE id = ? AND ended_at_server IS NULL",
        timestamp(endedAtServer),
        meteredSeconds,
        endedBy,
        consultationId);
  }

  // ------------------------------------------------------------------ mapping

  private static final RowMapper<BookingRow> MAPPER = BookingRepository::map;

  private static BookingRow map(ResultSet rs, int rowNum) throws SQLException {
    return new BookingRow(
        uuid(rs, "id"),
        uuid(rs, "customer_id"),
        uuid(rs, "expert_id"),
        uuid(rs, "expert_user_id"),
        uuid(rs, "category_id"),
        uuid(rs, "subcategory_id"),
        uuid(rs, "service_id"),
        rs.getString("state"),
        rs.getString("consultation_type"),
        rs.getString("pricing_model_applied"),
        instant(rs, "scheduled_start"),
        instant(rs, "scheduled_end"),
        instant(rs, "accepted_at"),
        instant(rs, "started_at"),
        instant(rs, "ended_at"),
        rs.getString("price_snapshot"),
        uuid(rs, "ai_session_id"),
        rs.getString("idempotency_key"),
        instant(rs, "created_at"),
        instant(rs, "updated_at"),
        rs.getString("currency"),
        rs.getString("country_code"));
  }

  private static java.sql.Timestamp timestamp(Instant instant) {
    return instant == null ? null : java.sql.Timestamp.from(instant);
  }

  private static Instant instant(ResultSet rs, String column) throws SQLException {
    java.sql.Timestamp value = rs.getTimestamp(column);
    return value == null ? null : value.toInstant();
  }

  private static UUID uuid(ResultSet rs, String column) throws SQLException {
    Object value = rs.getObject(column);
    if (value == null) {
      return null;
    }
    return value instanceof UUID id ? id : UUID.fromString(value.toString());
  }

  public record BookingRow(
      UUID id,
      UUID customerId,
      UUID expertId,
      UUID expertUserId,
      UUID categoryId,
      UUID subcategoryId,
      UUID serviceId,
      String state,
      String consultationType,
      String pricingModelApplied,
      Instant scheduledStart,
      Instant scheduledEnd,
      Instant acceptedAt,
      Instant startedAt,
      Instant endedAt,
      String priceSnapshotJson,
      UUID aiSessionId,
      String idempotencyKey,
      Instant createdAt,
      Instant updatedAt,
      String currency,
      String countryCode) {

    public BookingState stateEnum() {
      return BookingState.valueOf(state);
    }

    public boolean involves(UUID userId) {
      return (customerId != null && customerId.equals(userId))
          || (expertUserId != null && expertUserId.equals(userId));
    }
  }

  public record ConsultationRow(
      UUID id,
      UUID bookingId,
      String channel,
      Instant startedAtServer,
      Instant endedAtServer,
      long meteredSeconds,
      String endedBy) {}
}
