package com.popelry.platform.retention;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.popelry.platform.common.audit.AuditRepository;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Retention enforcement — Stage 9, {@code COMPLIANCE_MATRIX.md} §4.
 *
 * <p>§4 says "retention jobs are enforced in code (Stage 9), not by policy alone". Until this class
 * existed the policy was a row in a table in a document, which is a statement of intent rather than
 * a control.
 *
 * <p>Three properties matter more than the SQL:
 *
 * <ul>
 *   <li><b>Legal hold is absolute.</b> {@link RetentionDataset#underLegalHold()} datasets appear in
 *       the report as kept and are never touched, whatever the configuration says.
 *   <li><b>Bounded work.</b> Every statement is batched by physical row id and the run is capped,
 *       because an unbounded {@code DELETE} over {@code messages} is a table lock — an outage that
 *       looks like a maintenance job.
 *   <li><b>Disputes win.</b> Content backing an open complaint or a pending refund is exempt even
 *       after its clock has run out, because destroying evidence is the one error a retention job
 *       cannot recover from.
 * </ul>
 */
@Service
public class RetentionService {

  private static final Logger log = LoggerFactory.getLogger(RetentionService.class);

  private final JdbcTemplate jdbc;
  private final RetentionProperties properties;
  private final AuditRepository audit;

  public RetentionService(
      JdbcTemplate jdbc, RetentionProperties properties, AuditRepository audit) {
    this.jdbc = jdbc;
    this.properties = properties;
    this.audit = audit;
  }

  // ------------------------------------------------------------------ report

  /**
   * What is due, without touching anything.
   *
   * <p>This is the operationally useful half: "how much personal data is past its policy right now"
   * is the question a data-protection officer asks, and a job that only answered it after deleting
   * would have answered it too late to be evidence.
   */
  @Transactional(readOnly = true)
  public RetentionReport report(Instant now) {
    List<DatasetReport> rows = new ArrayList<>();
    for (RetentionDataset dataset : RetentionDataset.values()) {
      // Legal hold is checked first, and that ordering is load-bearing. Computing the period before
      // this branch meant one bad period anywhere in the enum took the whole report down with it —
      // and because a legal-hold dataset has no period to compute, every RETAIN row is a candidate
      // for that failure. The report is the screen a compliance officer reads; one dataset must not
      // be able to blank it.
      if (!RetentionPolicy.isSweepable(dataset)) {
        rows.add(
            new DatasetReport(
                dataset.name(),
                dataset.table(),
                dataset.action(),
                0L,
                null,
                0L,
                dataset.rationale()));
        continue;
      }

      Duration period = RetentionPolicy.periodFor(dataset, override(dataset));
      Instant cutoff = RetentionPolicy.cutoff(now, period);

      rows.add(
          new DatasetReport(
              dataset.name(),
              dataset.table(),
              dataset.action(),
              period.toDays(),
              cutoff,
              countDue(dataset, cutoff),
              dataset.rationale()));
    }
    return new RetentionReport(now, properties.isDryRun(), properties.isEnabled(), rows);
  }

  // ------------------------------------------------------------------ run

  /**
   * Sweeps every sweepable dataset.
   *
   * @param actorUserId the staff member, or {@code null} for the scheduler
   * @param actorRole the role recorded on the audit row
   * @param force execute even when {@link RetentionProperties#isDryRun()} is set. Only an explicit
   *     staff action uses this; the scheduler never does
   */
  public RetentionRun run(Instant now, UUID actorUserId, String actorRole, boolean force) {
    if (!properties.isEnabled()) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "retention is disabled for this environment; no sweep was performed");
    }
    boolean executes = force || !properties.isDryRun();

    List<DatasetRun> runs = new ArrayList<>();
    int total = 0;
    for (RetentionDataset dataset : RetentionDataset.values()) {
      if (!RetentionPolicy.isSweepable(dataset)) {
        runs.add(new DatasetRun(dataset.name(), dataset.action(), 0, 0, false, "legal hold"));
        continue;
      }

      Duration period = RetentionPolicy.periodFor(dataset, override(dataset));
      Instant cutoff = RetentionPolicy.cutoff(now, period);
      long due = countDue(dataset, cutoff);
      long affected = executes ? sweep(dataset, cutoff) : 0L;
      total += Math.toIntExact(affected);

      runs.add(
          new DatasetRun(
              dataset.name(),
              dataset.action(),
              due,
              affected,
              executes,
              period.toDays() + "d policy"));
      if (affected > 0) {
        log.info(
            "retention: swept {} {} rows created before {} ({}d policy)",
            affected,
            dataset.table(),
            cutoff,
            period.toDays());
      }
    }

    audit.record(
        actorUserId,
        actorRole,
        executes ? "RETENTION_SWEEP" : "RETENTION_REPORT",
        "retention",
        null,
        null,
        "{\"rows_affected\":" + total + ",\"executed\":" + executes + "}",
        executes ? "retention sweep requested" : "retention dry run",
        null,
        null,
        null);

    return new RetentionRun(now, executes, total, runs);
  }

  // ------------------------------------------------------------------ SQL

  /**
   * Batched sweep.
   *
   * <p>Batches are addressed by {@code ctid}, the physical row identifier. It is only stable within
   * a single statement, which is precisely the scope of one batch, and it sidesteps the two things
   * that make the obvious alternative awkward: the composite primary key on the partitioned {@code
   * ai_messages}, and row-level locking rules on partitioned tables.
   */
  private long sweep(RetentionDataset dataset, Instant cutoff) {
    int batch = Math.max(1, properties.getBatchSize());
    int cap = Math.max(batch, properties.getMaxRowsPerRun());
    long affected = 0L;

    while (affected < cap) {
      int size = (int) Math.min(batch, cap - affected);
      int changed = applyOnce(dataset, cutoff, size);
      if (changed == 0) {
        break;
      }
      affected += changed;
    }
    if (affected >= cap) {
      log.warn(
          "retention: {} reached the {} row cap; the remainder is swept on the next run",
          dataset.table(),
          cap);
    }
    return affected;
  }

  private int applyOnce(RetentionDataset dataset, Instant cutoff, int limit) {
    String table = dataset.table();
    String batch =
        " WHERE ctid IN (SELECT ctid FROM "
            + table
            + duePredicate(dataset)
            + " LIMIT "
            + limit
            + ")";

    if (dataset.action() == RetentionAction.ANONYMISE) {
      return jdbc.update(
          "UPDATE " + table + " SET " + anonymiseClause(dataset) + batch, Timestamp.from(cutoff));
    }
    return jdbc.update("DELETE FROM " + table + batch, Timestamp.from(cutoff));
  }

  private long countDue(RetentionDataset dataset, Instant cutoff) {
    Long count =
        jdbc.queryForObject(
            "SELECT count(*) FROM " + dataset.table() + duePredicate(dataset),
            Long.class,
            Timestamp.from(cutoff));
    return count == null ? 0L : count;
  }

  /**
   * The rows a sweep may act on: past their period, not already anonymised, and not under dispute.
   *
   * <p>Shared by the sweep's batch subquery and the due count so the number reported and the set
   * actually acted on cannot diverge — a report that says "1,000 rows due" while the sweep clears a
   * different set is the failure this method exists to prevent.
   */
  private String duePredicate(RetentionDataset dataset) {
    return " WHERE "
        + ageColumn(dataset)
        + " < ?"
        + alreadyAnonymisedGuard(dataset)
        + extraPredicate(dataset);
  }

  /**
   * Excludes rows an earlier sweep already anonymised.
   *
   * <p>An {@link RetentionAction#ANONYMISE} sweep clears the content column but leaves the age
   * column ({@code created_at}) untouched, so the row matches {@code created_at < cutoff} forever.
   * Without this guard the batch subquery re-selects rows it has just cleared: {@code ctid} is
   * physical and a row gets a new one on {@code UPDATE}, so the sweep makes no real progress yet
   * keeps counting affected rows until it reaches {@link RetentionProperties#getMaxRowsPerRun()}.
   * Against a table holding a handful of messages it reported twenty thousand rows swept and ran
   * for minutes, which is exactly the outage this class's "bounded work" rule is meant to avoid.
   * The now-null content column is the only honest marker of "already swept", so it is the progress
   * condition.
   */
  static String alreadyAnonymisedGuard(RetentionDataset dataset) {
    return switch (dataset) {
      case MESSAGES -> " AND body IS NOT NULL";
      case AI_MESSAGES -> " AND content IS NOT NULL";
      default -> "";
    };
  }

  /**
   * The column whose timestamp defines the dataset's age.
   *
   * <p>Not always {@code created_at}. A refresh token's clock stops at expiry rather than at issue,
   * otherwise a long-lived token issued today is swept as soon as it ages past the policy while
   * still being perfectly valid. Expert documents upload at {@code uploaded_at}, which is the same
   * instant under a name that says what it means.
   */
  static String ageColumn(RetentionDataset dataset) {
    return switch (dataset) {
      case REFRESH_TOKENS -> "expires_at";
      case EXPERT_DOCUMENTS -> "uploaded_at";
      default -> "created_at";
    };
  }

  /** Content replacement per dataset. Never a blanket "set every column to null". */
  static String anonymiseClause(RetentionDataset dataset) {
    return switch (dataset) {
      case MESSAGES -> "body = NULL, deleted_at = now()";
      // content_redacted exists precisely so the raw text can go while the safety-relevant residue
      // stays. Clearing content alone is the entire reason that column is there.
      case AI_MESSAGES -> "content = NULL";
      default ->
          throw new IllegalStateException(
              dataset + " is " + dataset.action() + " and declares no anonymise clause");
    };
  }

  /**
   * Dataset-specific exemptions.
   *
   * <p>The dispute exemption is the one that matters. {@code COMPLIANCE_MATRIX.md} §7 requires
   * evidence preservation, and a chat transcript is the evidence behind a complaint or a refund;
   * sweeping it while the case is open destroys the record the case is being decided from.
   */
  private String extraPredicate(RetentionDataset dataset) {
    if (dataset == RetentionDataset.MESSAGES && properties.isPreserveDisputedContent()) {
      return " AND consultation_id NOT IN ("
          + "SELECT c.id FROM consultations c"
          + " JOIN bookings b ON b.id = c.booking_id"
          + " WHERE b.id IN (SELECT booking_id FROM complaints"
          + "                  WHERE booking_id IS NOT NULL"
          + "                    AND status IN ('OPEN','INVESTIGATING','ESCALATED'))"
          + " OR b.id IN (SELECT booking_id FROM refund_requests WHERE state = 'PENDING'))";
    }
    return "";
  }

  private Integer override(RetentionDataset dataset) {
    return RetentionPolicy.overrideFor(dataset, properties.getPeriodDays());
  }

  // ------------------------------------------------------------------ shapes

  public record RetentionReport(
      Instant asOf,
      @JsonProperty("dry_run") boolean dryRun,
      boolean enabled,
      List<DatasetReport> datasets) {}

  public record DatasetReport(
      String dataset,
      String table,
      RetentionAction action,
      @JsonProperty("period_days") long periodDays,
      @JsonProperty("due_before") Instant dueBefore,
      @JsonProperty("rows_due") long rowsDue,
      String rationale) {}

  public record RetentionRun(
      Instant asOf,
      boolean executed,
      @JsonProperty("rows_affected") int rowsAffected,
      List<DatasetRun> datasets) {}

  public record DatasetRun(
      String dataset,
      RetentionAction action,
      @JsonProperty("rows_due") long rowsDue,
      @JsonProperty("rows_affected") long rowsAffected,
      boolean executed,
      String note) {}
}
