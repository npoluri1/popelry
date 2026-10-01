package com.popelry.platform.consent.service;

import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Consent — Stage 9.
 *
 * <p>MASTER_PLAN §10: a single {@code consent = true} boolean is not an acceptable record. Every
 * row carries purpose, policy version, source and country, and withdrawal appends a new row with
 * {@code granted = false} rather than updating history — the point being that "what did this user
 * agree to, and when?" must have one answer for any timestamp, forever.
 *
 * <p>{@code current()} resolves the latest row per purpose so clients can render toggles from one
 * call.
 */
@Service
public class ConsentService {

  private static final Set<String> PURPOSES =
      Set.of("MARKETING", "ANALYTICS", "AI_PROCESSING", "CALL_RECORDING", "DATA_SHARE", "TERMS");
  private static final Set<String> SOURCES = Set.of("REGISTER", "SETTINGS", "CHECKOUT", "ADMIN");
  private static final String CURRENT_POLICY_VERSION = "2026-09";

  private final JdbcTemplate jdbc;

  public ConsentService(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  @Transactional
  public ConsentView grant(
      UUID userId, String purpose, boolean granted, String source, String countryCode) {
    String normalisedPurpose = purpose == null ? "" : purpose.trim().toUpperCase();
    String normalisedSource = source == null ? "SETTINGS" : source.trim().toUpperCase();

    if (!PURPOSES.contains(normalisedPurpose)) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "purpose must be one of " + PURPOSES,
          Map.of("purpose", String.valueOf(purpose)));
    }
    if (!SOURCES.contains(normalisedSource)) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "source must be one of " + SOURCES,
          Map.of("source", String.valueOf(source)));
    }

    UUID id = UUID.randomUUID();
    jdbc.update(
        "INSERT INTO consents (id, user_id, purpose, policy_version, granted, granted_at,"
            + " withdrawn_at, source, country_code)"
            + " VALUES (?, ?, CAST(? AS VARCHAR(40)), ?, ?, CASE WHEN ? THEN now() END,"
            + " CASE WHEN ? THEN now() END, CAST(? AS VARCHAR(20)), ?)",
        id,
        userId,
        normalisedPurpose,
        CURRENT_POLICY_VERSION,
        granted,
        granted,
        !granted,
        normalisedSource,
        countryCode);

    return new ConsentView(id, normalisedPurpose, CURRENT_POLICY_VERSION, granted, granted);
  }

  @Transactional(readOnly = true)
  public List<ConsentView> current(UUID userId) {
    return jdbc
        .query(
            "SELECT DISTINCT ON (purpose) id, purpose, policy_version, granted, withdrawn_at IS"
                + " NULL AND granted AS active FROM consents WHERE user_id = ?"
                + " ORDER BY purpose, created_at DESC",
            (rs, rowNum) ->
                new ConsentView(
                    UUID.fromString(rs.getString("id")),
                    rs.getString("purpose"),
                    rs.getString("policy_version"),
                    rs.getBoolean("granted"),
                    rs.getBoolean("active")),
            userId)
        .stream()
        .toList();
  }

  public record ConsentView(
      UUID id,
      String purpose,
      @com.fasterxml.jackson.annotation.JsonProperty("policy_version") String policyVersion,
      boolean granted,
      boolean active) {}
}
