package com.popelry.platform.review.service;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.popelry.platform.common.audit.AuditRepository;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The staff side of complaints — Stage 8, item D7.
 *
 * <p>{@link ComplaintService} is the customer's surface (file and read your own). This is the
 * operator's: the queue to work and the resolution to record. Kept separate so the customer-facing
 * controller never grows an operator branch — the two have different audiences, scopes and failure
 * modes.
 *
 * <p>Resolution is a compare-and-set on a non-terminal status, so two operators racing the same
 * complaint produce one resolution and a {@code 409}, not two overwriting rows.
 */
@Service
public class ComplaintAdminService {

  private static final Logger log = LoggerFactory.getLogger(ComplaintAdminService.class);

  private static final Set<String> OPEN_STATUSES = Set.of("OPEN", "INVESTIGATING", "ESCALATED");
  private static final Set<String> RESOLVABLE =
      Set.of("INVESTIGATING", "RESOLVED", "DISMISSED");

  private final JdbcTemplate jdbc;
  private final AuditRepository audit;

  public ComplaintAdminService(JdbcTemplate jdbc, AuditRepository audit) {
    this.jdbc = jdbc;
    this.audit = audit;
  }

  /** The operator queue, newest first, optionally filtered by state or severity. */
  @Transactional(readOnly = true)
  public List<ComplaintRow> queue(String state, String severity, int limit) {
    StringBuilder sql =
        new StringBuilder(
            "SELECT id, booking_id, reporter_id, category, severity, description, status,"
                + " assigned_to, resolution, created_at, resolved_at FROM complaints");
    List<String> conditions = new java.util.ArrayList<>();
    List<Object> args = new java.util.ArrayList<>();
    addFilter(conditions, args, "status", normalise(state));
    addFilter(conditions, args, "severity", normalise(severity));
    if (!conditions.isEmpty()) {
      sql.append(" WHERE ").append(String.join(" AND ", conditions));
    }
    sql.append(" ORDER BY created_at DESC LIMIT ?");
    args.add(Math.max(1, Math.min(limit, 200)));
    return jdbc.query(sql.toString(), MAPPER, args.toArray());
  }

  /** Counts of open work by severity, for a queue header. */
  @Transactional(readOnly = true)
  public Map<String, Integer> openBySeverity() {
    Map<String, Integer> counts = new java.util.LinkedHashMap<>();
    counts.put("LOW", 0);
    counts.put("MEDIUM", 0);
    counts.put("HIGH", 0);
    counts.put("CRITICAL", 0);
    jdbc.query(
        "SELECT severity, COUNT(*) AS count FROM complaints WHERE status IN"
            + " ('OPEN','INVESTIGATING','ESCALATED') GROUP BY severity",
        rs -> {
          counts.put(rs.getString("severity"), rs.getInt("count"));
        });
    return counts;
  }

  /**
   * Records an operator's resolution.
   *
   * @param status one of INVESTIGATING, RESOLVED, DISMISSED
   */
  @Transactional
  public ComplaintRow resolve(
      UUID actorId, String actorRole, UUID complaintId, String status, String resolution) {
    String normalised = normalise(status);
    if (!RESOLVABLE.contains(normalised)) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "status must be one of " + RESOLVABLE,
          Map.of("status", String.valueOf(status)));
    }
    if (("RESOLVED".equals(normalised) || "DISMISSED".equals(normalised))
        && (resolution == null || resolution.isBlank())) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR, "A resolution note is required to close a complaint");
    }

    ComplaintRow existing = find(complaintId);
    if (!OPEN_STATUSES.contains(existing.status())) {
      throw new BusinessRuleException(
          ErrorCode.INVALID_STATE_TRANSITION,
          "This complaint is already closed",
          Map.of("current_state", existing.status()));
    }

    Instant resolvedAt =
        "INVESTIGATING".equals(normalised) ? null : Instant.now();
    int updated =
        jdbc.update(
            "UPDATE complaints SET status = CAST(? AS VARCHAR(20)), resolution = ?,"
                + " resolved_at = ? WHERE id = ? AND status IN ('OPEN','INVESTIGATING','ESCALATED')",
            normalised,
            resolution,
            resolvedAt == null ? null : java.sql.Timestamp.from(resolvedAt),
            complaintId);
    if (updated != 1) {
      throw new BusinessRuleException(
          ErrorCode.CONCURRENT_MODIFICATION,
          "This complaint was resolved by someone else",
          Map.of("complaint_id", complaintId.toString()));
    }

    try {
      audit.record(
          actorId,
          actorRole,
          "COMPLAINT_" + normalised,
          "complaint",
          complaintId,
          null,
          "{\"status\":\"" + normalised + "\"}",
          resolution,
          null,
          null,
          null);
    } catch (RuntimeException auditFailure) {
      log.warn("could not record audit for complaint {}: {}", complaintId, auditFailure.getMessage());
    }
    return find(complaintId);
  }

  @Transactional(readOnly = true)
  public ComplaintRow find(UUID complaintId) {
    return jdbc
        .query(
            "SELECT id, booking_id, reporter_id, category, severity, description, status,"
                + " assigned_to, resolution, created_at, resolved_at FROM complaints WHERE id = ?",
            MAPPER,
            complaintId)
        .stream()
        .findFirst()
        .orElseThrow(
            () ->
                new BusinessRuleException(
                    ErrorCode.NOT_FOUND,
                    "Complaint not found",
                    Map.of("complaint_id", complaintId.toString())));
  }

  // ------------------------------------------------------------------ helpers

  private static void addFilter(
      List<String> conditions, List<Object> args, String column, String value) {
    if (value == null || value.isBlank()) {
      return;
    }
    conditions.add(column + " = ?");
    args.add(value);
  }

  private static String normalise(String value) {
    return value == null ? null : value.trim().toUpperCase(java.util.Locale.ROOT);
  }

  private static final org.springframework.jdbc.core.RowMapper<ComplaintRow> MAPPER =
      (rs, rowNum) ->
          new ComplaintRow(
              rs.getObject("id", UUID.class),
              rs.getObject("booking_id", UUID.class),
              rs.getObject("reporter_id", UUID.class),
              rs.getString("category"),
              rs.getString("severity"),
              rs.getString("description"),
              rs.getString("status"),
              rs.getObject("assigned_to", UUID.class),
              rs.getString("resolution"),
              rs.getTimestamp("created_at") == null
                  ? null
                  : rs.getTimestamp("created_at").toInstant(),
              rs.getTimestamp("resolved_at") == null
                  ? null
                  : rs.getTimestamp("resolved_at").toInstant());

  public record ComplaintRow(
      UUID id,
      @JsonProperty("booking_id") UUID bookingId,
      @JsonProperty("reporter_id") UUID reporterId,
      String category,
      String severity,
      String description,
      String status,
      @JsonProperty("assigned_to") UUID assignedTo,
      String resolution,
      @JsonProperty("created_at") Instant createdAt,
      @JsonProperty("resolved_at") Instant resolvedAt) {}
}
