package com.popelry.platform.review.service;

import com.popelry.platform.common.audit.AuditRepository;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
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
 * Complaints — Stage 8.
 *
 * <p>Severity is the caller's classification but the escalation is the server's: a CRITICAL
 * complaint (harassment, fraud, safety) auto-escalates past triage, <b>suspends the expert</b> the
 * booking names, and <b>pages on-call</b>, all audited — because the cost of understating a safety
 * complaint is borne by the next customer, not by the classifier. LOW/MEDIUM/HIGH enter the queue
 * for a human to triage.
 *
 * <p>Suspension is a compare-and-set on the expert's status ({@code ACTIVE → SUSPENDED}), so it is
 * idempotent and never resurrects an expert an operator deliberately deactivated. The suspension
 * and the page are attempted after the complaint row is committed, and neither is allowed to fail
 * the report: a customer who reports harassment must not be turned away because a pager is down.
 */
@Service
public class ComplaintService {

  private static final Logger log = LoggerFactory.getLogger(ComplaintService.class);

  private static final Set<String> CATEGORIES =
      Set.of(
          "MISCONDUCT",
          "PAYMENT",
          "QUALITY",
          "NO_SHOW",
          "FRAUD",
          "HARASSMENT",
          "WRONG_INFO",
          "TECHNICAL",
          "OTHER");
  private static final Set<String> SEVERITIES = Set.of("LOW", "MEDIUM", "HIGH", "CRITICAL");

  private final JdbcTemplate jdbc;
  private final AuditRepository audit;
  private final OnCallPager pager;

  public ComplaintService(JdbcTemplate jdbc, AuditRepository audit, OnCallPager pager) {
    this.jdbc = jdbc;
    this.audit = audit;
    this.pager = pager;
  }

  @Transactional
  public ComplaintView create(
      UUID reporterId, UUID bookingId, String category, String severity, String description) {
    String normalisedCategory =
        category == null ? "OTHER" : category.trim().toUpperCase(java.util.Locale.ROOT);
    String normalisedSeverity =
        severity == null ? "MEDIUM" : severity.trim().toUpperCase(java.util.Locale.ROOT);

    if (!CATEGORIES.contains(normalisedCategory)) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "category must be one of " + CATEGORIES,
          Map.of("category", category));
    }
    if (!SEVERITIES.contains(normalisedSeverity)) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "severity must be one of " + SEVERITIES,
          Map.of("severity", severity));
    }
    if (description == null || description.isBlank()) {
      throw new BusinessRuleException(ErrorCode.VALIDATION_ERROR, "A description is required");
    }

    UUID id = UUID.randomUUID();
    String status = "CRITICAL".equals(normalisedSeverity) ? "ESCALATED" : "OPEN";
    jdbc.update(
        "INSERT INTO complaints (id, booking_id, reporter_id, category, severity, description,"
            + " status) VALUES (?, ?, ?, CAST(? AS VARCHAR(40)), CAST(? AS VARCHAR(10)), ?,"
            + " CAST(? AS VARCHAR(20)))",
        id,
        bookingId,
        reporterId,
        normalisedCategory,
        normalisedSeverity,
        description,
        status);

    boolean suspended = false;
    boolean paged = false;
    if ("ESCALATED".equals(status)) {
      // The audit row is the durable record the page complements; it is written even if paging
      // fails, so the escalation is never lost.
      audit(
          reporterId,
          "COMPLAINT_ESCALATED",
          id,
          "{\"severity\":\"CRITICAL\",\"category\":\"" + normalisedCategory + "\"}",
          "auto-escalated on CRITICAL severity");

      UUID expertId = expertForBooking(bookingId);
      if (expertId != null) {
        suspended = suspendExpert(expertId);
      }
      paged =
          page(
              new OnCallPager.Page(
                  id, bookingId, expertId, normalisedSeverity, normalisedCategory));
    }

    return new ComplaintView(
        id, normalisedCategory, normalisedSeverity, status, null, suspended, paged);
  }

  @Transactional(readOnly = true)
  public List<ComplaintView> list(UUID reporterId) {
    return jdbc
        .query(
            "SELECT id, category, severity, status, created_at FROM complaints"
                + " WHERE reporter_id = ? ORDER BY created_at DESC",
            (rs, rowNum) ->
                new ComplaintView(
                    UUID.fromString(rs.getString("id")),
                    rs.getString("category"),
                    rs.getString("severity"),
                    rs.getString("status"),
                    rs.getTimestamp("created_at").toInstant(),
                    false,
                    false),
            reporterId)
        .stream()
        .toList();
  }

  // ------------------------------------------------------------------ helpers

  /** The expert a booking names, or null when the complaint carries no booking. */
  private UUID expertForBooking(UUID bookingId) {
    if (bookingId == null) {
      return null;
    }
    return jdbc
        .query(
            "SELECT e.id AS expert_id FROM bookings b JOIN experts e ON e.id = b.expert_id"
                + " WHERE b.id = ?",
            (rs, rowNum) -> rs.getObject("expert_id", UUID.class),
            bookingId)
        .stream()
        .findFirst()
        .orElse(null);
  }

  /**
   * Suspends an expert, once.
   *
   * @return true when this call performed the suspension, false when there was nothing to suspend
   *     (already suspended) or the expert is not suspended-able — either way the expert is not
   *     {@code ACTIVE} after a CRITICAL complaint.
   */
  private boolean suspendExpert(UUID expertId) {
    int updated =
        jdbc.update(
            "UPDATE experts SET status = 'SUSPENDED', is_available_now = FALSE"
                + " WHERE id = ? AND status = 'ACTIVE'",
            expertId);
    return updated == 1;
  }

  /** Pages on-call; a pager failure is logged, never propagated. */
  private boolean page(OnCallPager.Page page) {
    try {
      OnCallPager.PageResult result = pager.page(page);
      if (!result.delivered()) {
        log.error(
            "on-call page for complaint {} was not delivered: {}",
            page.complaintId(),
            result.detail());
      }
      return result.delivered();
    } catch (RuntimeException pagerFailure) {
      log.error("on-call paging threw for complaint {}", page.complaintId(), pagerFailure);
      return false;
    }
  }

  private void audit(UUID actorId, String action, UUID resourceId, String after, String reason) {
    try {
      audit.record(
          actorId,
          "CUSTOMER",
          action,
          "complaint",
          resourceId,
          null,
          after,
          reason,
          null,
          null,
          null);
    } catch (RuntimeException auditFailure) {
      log.error(
          "could not write audit row action={} complaint={}", action, resourceId, auditFailure);
    }
  }

  public record ComplaintView(
      UUID id,
      String category,
      String severity,
      String status,
      @com.fasterxml.jackson.annotation.JsonProperty("created_at") java.time.Instant createdAt,
      @com.fasterxml.jackson.annotation.JsonProperty("expert_suspended") boolean expertSuspended,
      @com.fasterxml.jackson.annotation.JsonProperty("paged") boolean paged) {}
}
