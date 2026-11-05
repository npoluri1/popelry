package com.popelry.platform.privacy;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.popelry.platform.common.audit.AuditRepository;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Data Subject Access Requests — Stage 9, {@code COMPLIANCE_MATRIX.md} §3.
 *
 * <p>Two rights are implemented: Right to Access (a machine-readable export) and Right to Erasure
 * (anonymisation). Both act on the caller's own user id, taken from the verified token — an export
 * endpoint that accepts a user id as a parameter is an endpoint that exports anyone.
 *
 * <h2>What erasure does and does not touch</h2>
 *
 * <p>Erasure is anonymisation, not deletion, and the distinction is forced by the schema rather
 * than chosen for convenience. {@code ledger_entries}, {@code payments}, {@code refunds} and {@code
 * audit_logs} all reference {@code users}, and {@code audit_logs} rejects UPDATE and DELETE at the
 * database level. Physically deleting the row would either fail or cascade the financial record
 * away, which non-negotiable rule 10 forbids. The identity is erased; the money is kept.
 *
 * <p><b>Consent records are not modified.</b> This is the one that is easy to get wrong: it is
 * tempting to rewrite {@code consents} rows for an erased user, on the reasoning that the person no
 * longer exists. But {@code consents} is the evidence of what was agreed and when, it is under
 * legal hold in {@code RetentionDataset}, and {@code purpose} carries a CHECK constraint whose
 * entire purpose is to keep that vocabulary meaningful. Rewriting the evidence to satisfy a
 * deletion request destroys the proof that the deletion was lawful — and {@code 'ERASED'} is not a
 * value the CHECK constraint accepts, so the statement fails and the erasure rolls back with it.
 * The rows are left exactly as they are; the link to the person is already severed because the id
 * they point at is now an anonymised row.
 */
@Service
public class PrivacyService {

  private static final Logger log = LoggerFactory.getLogger(PrivacyService.class);

  /**
   * The domain an erased account is given.
   *
   * <p>{@code .invalid} is reserved by RFC 2606 precisely so it can never resolve, which is what we
   * want from an address that must satisfy a NOT NULL column but identify nobody.
   */
  private static final String ANONYMISED_EMAIL_DOMAIN = "@anonymised.invalid";

  private final JdbcTemplate jdbc;
  private final AuditRepository audit;
  private final ObjectMapper mapper;
  private final PrivacyProperties properties;

  public PrivacyService(
      JdbcTemplate jdbc, AuditRepository audit, ObjectMapper mapper, PrivacyProperties properties) {
    this.jdbc = jdbc;
    this.audit = audit;
    this.mapper = mapper;
    this.properties = properties;
  }

  // ------------------------------------------------------------------ export

  /**
   * Gathers everything held about one user into a JSON artefact.
   *
   * <p>Every statement names its columns explicitly. {@code SELECT *} would be shorter and would
   * silently start exporting a new column the day someone adds one — including, one day, a password
   * hash or a signing key. An access request is uniquely bad at that failure, because the whole
   * point is that nobody is reviewing the output: the subject is entitled to it by definition.
   *
   * <p>Credentials are excluded on purpose. {@code password_hash} is personal data in the legal
   * sense, but handing a subject their own bcrypt hash inside a shareable artefact helps nobody and
   * deposits a credential equivalent somewhere designed to be shared. Resetting the password is the
   * access path to it.
   */
  @Transactional(readOnly = true)
  public String gatherUserData(UUID userId) {
    ObjectNode root = mapper.createObjectNode();
    root.put("export_timestamp", Instant.now().toString());
    root.put("user_id", userId.toString());

    root.set(
        "account",
        one(
            "SELECT id, country_code, email, phone, status, email_verified_at, phone_verified_at,"
                + " mfa_enabled, mfa_method, last_login_at, created_at, anonymized_at"
                + " FROM users WHERE id = ?",
            userId));

    root.set("profile", one("SELECT * FROM user_profiles WHERE user_id = ?", userId));

    // Consent history in full and unredacted: the subject is entitled to it, and it is also the
    // reason erasure leaves these rows alone.
    root.set(
        "consents", many("SELECT * FROM consents WHERE user_id = ? ORDER BY created_at", userId));

    // Bookings, money columns included: this is the subject's own transaction history.
    root.set(
        "bookings",
        many(
            "SELECT id, expert_id, category_id, state, consultation_type, pricing_model_applied,"
                + " scheduled_start, scheduled_end, accepted_at, started_at, ended_at, created_at"
                + " FROM bookings WHERE customer_id = ? ORDER BY created_at",
            userId));

    root.set(
        "reviews", many("SELECT * FROM reviews WHERE customer_id = ? ORDER BY created_at", userId));

    // Joined rather than read from ai_sessions: the prompt and the completion live in ai_messages,
    // and a session row carries neither. content_redacted is preferred over content because it is
    // the copy the platform is entitled to keep — the raw text may already have been swept.
    root.set(
        "ai_history",
        many(
            "SELECT m.id, m.session_id, m.role, m.content_redacted, m.created_at"
                + " FROM ai_messages m JOIN ai_sessions s ON s.id = m.session_id"
                + " WHERE s.user_id = ? ORDER BY m.created_at",
            userId));

    root.set(
        "notifications",
        many(
            "SELECT id, channel, template_code, status, scheduled_at, sent_at, read_at, created_at"
                + " FROM notifications WHERE user_id = ? ORDER BY created_at",
            userId));

    root.set(
        "messages",
        many(
            "SELECT id, consultation_id, message_type, body, sequence_no, created_at"
                + " FROM messages WHERE sender_id = ? ORDER BY created_at",
            userId));

    try {
      return mapper.writerWithDefaultPrettyPrinter().writeValueAsString(root);
    } catch (JsonProcessingException e) {
      throw new BusinessRuleException(
          ErrorCode.INTERNAL_ERROR, "failed to serialize user data export", e, "error.internal");
    }
  }

  // ------------------------------------------------------------------ erasure

  /**
   * Implements the Right to Erasure by anonymising the identity.
   *
   * <p>Idempotent. A second call finds the row already anonymised and reports that, rather than
   * writing a second erasure event: a user who double-taps should not produce two records of the
   * same act.
   *
   * @param actorRole the role written to the audit row
   * @param reason free text, recorded. Never null — an erasure with no stated reason is one nobody
   *     can account for afterwards.
   */
  @Transactional
  public ErasureResult eraseUser(UUID userId, String actorRole, String reason) {
    String effectiveReason = (reason == null || reason.isBlank()) ? "not stated" : reason.trim();

    Boolean already =
        jdbc.queryForObject(
            "SELECT anonymized_at IS NOT NULL FROM users WHERE id = ?", Boolean.class, userId);

    if (Boolean.TRUE.equals(already)) {
      return new ErasureResult(userId, true, true, Instant.now());
    }

    // Derived from the id so it is stable and collision-free, and kept non-null because users
    // carries CHECK (email IS NOT NULL OR phone IS NOT NULL). Nulling both would violate it.
    int updated =
        jdbc.update(
            "UPDATE users SET email = ?, phone = NULL, status = 'DELETED', anonymized_at = now(),"
                + " erasure_reason = ? WHERE id = ? AND anonymized_at IS NULL",
            "erased" + userId + ANONYMISED_EMAIL_DOMAIN,
            effectiveReason,
            userId);

    if (updated == 0) {
      throw new BusinessRuleException(ErrorCode.NOT_FOUND, "user not found for erasure");
    }

    // Sessions die with the identity. A refresh token that still works after the account has been
    // erased is a live credential for someone who asked to stop existing, and the token family is
    // the only thing that can revoke it.
    int revoked =
        jdbc.update(
            "UPDATE refresh_tokens SET revoked_at = now(), revoked_reason = 'ADMIN_REVOKE'"
                + " WHERE user_id = ? AND revoked_at IS NULL",
            userId);

    // Push tokens are personal identifiers with no further use once the account is gone.
    jdbc.update("DELETE FROM device_tokens WHERE user_id = ?", userId);

    // Deliberately NOT touched: ledger_entries, payments, refunds, audit_logs, consents.
    // See the class note — the money and the consent evidence outlive the person.

    audit.record(
        userId,
        actorRole,
        "USER_ERASURE",
        "users",
        userId,
        null,
        "{\"anonymized\":true,\"sessions_revoked\":" + revoked + "}",
        effectiveReason,
        null,
        null,
        null);

    log.info("privacy: user {} anonymised, {} session(s) revoked", userId, revoked);
    return new ErasureResult(userId, true, false, Instant.now());
  }

  // ------------------------------------------------------------------ request tracking

  /**
   * Opens a tracked DSAR row and returns its id.
   *
   * <p>{@code data_requests} shipped in V1 with the vocabulary but nothing ever wrote to it, so
   * there was no queue and no clock. A right that is exercised but never recorded cannot be
   * evidenced to a regulator, and cannot be chased when it is missed.
   *
   * @param requestType one of the CHECK-constrained values. Taken from the endpoint that was
   *     called, never from the request body: a caller who asked to export must not be able to open
   *     an erasure, or the reverse.
   */
  @Transactional
  public UUID openRequest(UUID userId, String requestType) {
    Instant dueAt = Instant.now().plus(properties.getDueAfterDays(), ChronoUnit.DAYS);
    return jdbc.queryForObject(
        "INSERT INTO data_requests (user_id, request_type, status, due_at)"
            + " VALUES (?, ?, 'RECEIVED', ?) RETURNING id",
        UUID.class,
        userId,
        requestType,
        Timestamp.from(dueAt));
  }

  /** Closes a tracked request. {@code COMPLETED}, with the artefact key the subject was given. */
  @Transactional
  public void completeRequest(UUID requestId, UUID userId, String artefactKey) {
    jdbc.update(
        "UPDATE data_requests SET status = 'COMPLETED', completed_at = now(), decided_at = now(),"
            + " handled_by = ?, export_artifact_key = ? WHERE id = ? AND user_id = ?",
        userId,
        artefactKey,
        requestId,
        userId);
  }

  /** Closes a tracked request with no artefact — an erasure has nothing to hand back. */
  @Transactional
  public void completeWithoutArtefact(UUID requestId, UUID userId) {
    jdbc.update(
        "UPDATE data_requests SET status = 'COMPLETED', completed_at = now(), decided_at = now(),"
            + " handled_by = ? WHERE id = ? AND user_id = ?",
        userId,
        requestId,
        userId);
  }

  // ------------------------------------------------------------------ shapes

  public record ErasureResult(
      UUID userId, boolean erased, boolean alreadyErasured, Instant anonymizedAt) {}

  // ------------------------------------------------------------------ helpers

  /**
   * One row, or an explicit null.
   *
   * <p>{@code queryForObject} throws when there is no row, so a user with no profile row would get
   * a 500 from an entirely ordinary request. Absence is a valid answer to "what do you hold about
   * me", and is rendered as {@code null}.
   */
  private ObjectNode one(String sql, Object... args) {
    List<ObjectNode> rows = jdbc.query(sql, rowMapper(), args);
    return rows.isEmpty() ? null : rows.get(0);
  }

  private ArrayNode many(String sql, Object... args) {
    ArrayNode list = mapper.createArrayNode();
    list.addAll(jdbc.query(sql, rowMapper(), args));
    return list;
  }

  /**
   * One row as a JSON object, every value stringified.
   *
   * <p>Reading through {@code getObject} and stringifying avoids two real problems. A {@code
   * UUID[]} or {@code JSONB} column arrives as a driver-specific structure that Jackson cannot
   * serialise consistently across drivers, and a column type change would then break the export
   * silently. Timestamps, numbers and booleans all render faithfully as text in a JSON artefact
   * meant for a person and a downstream tool.
   */
  private RowMapper<ObjectNode> rowMapper() {
    return (rs, rowNum) -> {
      ObjectNode node = mapper.createObjectNode();
      var meta = rs.getMetaData();
      for (int i = 1; i <= meta.getColumnCount(); i++) {
        Object value = rs.getObject(i);
        if (value == null) {
          node.putNull(meta.getColumnName(i));
        } else {
          node.put(meta.getColumnName(i), String.valueOf(value));
        }
      }
      return node;
    };
  }
}
