package com.popelry.platform.common.audit;

import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/**
 * Append-only governance records.
 *
 * <p>Non-negotiable rule 10: <b>financial and audit records are append-only.</b> {@code audit_logs}
 * is partitioned by month and carries triggers that reject UPDATE and DELETE (V1), so a correction
 * here is another row, never an edit. This repository therefore has exactly one method.
 *
 * <p>Every write is best-effort in the sense that it must never change the caller's outcome — a
 * booking that succeeded but could not be audited is a gap to alert on, not a booking to fail. That
 * is why the callers log-and-continue around it rather than wrapping it in the same transaction
 * that decides the request.
 */
@Repository
public class AuditRepository {

  private static final String INSERT =
      "INSERT INTO audit_logs (actor_user_id, actor_role, action, resource_type, resource_id,"
          + " before_state, after_state, reason, ip_address, user_agent, country_code)"
          + " VALUES (?, ?, ?, ?, ?, CAST(? AS jsonb), CAST(? AS jsonb), ?, CAST(? AS inet), ?, ?)";

  private final JdbcTemplate jdbc;

  public AuditRepository(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  /**
   * Records one auditable action.
   *
   * @param beforeJson JSON of the state before, or {@code null} for a creation
   * @param afterJson JSON of the state after, or {@code null} for a deletion
   * @param ipAddress a single address, never the raw {@code X-Forwarded-For} chain — the chain is
   *     not an {@code inet}
   */
  public void record(
      UUID actorUserId,
      String actorRole,
      String action,
      String resourceType,
      UUID resourceId,
      String beforeJson,
      String afterJson,
      String reason,
      String ipAddress,
      String userAgent,
      String countryCode) {
    jdbc.update(
        INSERT,
        actorUserId,
        actorRole,
        action,
        resourceType,
        resourceId,
        beforeJson,
        afterJson,
        reason,
        blankToNull(ipAddress),
        userAgent,
        countryCode);
  }

  private static String blankToNull(String value) {
    return value == null || value.isBlank() ? null : value;
  }
}
