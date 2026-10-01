package com.popelry.platform.ai.repository;

import java.util.Collection;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/**
 * Persistence for AI sessions.
 *
 * <p>{@code ai_sessions} is the audit record of what the model was asked and what it decided:
 * prompt version, model, tokens, cost, latency and the safety flags. It exists for three reasons,
 * and the third is the one that gets forgotten:
 *
 * <ol>
 *   <li>Cost per consultation is a unit-economics input, and it cannot be reconstructed later from
 *       a provider dashboard that has already aged out.
 *   <li>A customer disputing a classification needs the original request and result.
 *   <li>When a prompt change makes answers worse, the session rows are the only before/after data
 *       that exists. Without them the regression is invisible and the fix is guesswork.
 * </ol>
 *
 * <p>Message content is stored alongside so a support agent can read the actual exchange. It is
 * marked with the role so the customer's own words are never confused with the model's.
 */
@Repository
public class AiSessionRepository {

  private final JdbcTemplate jdbc;

  public AiSessionRepository(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  /**
   * Records a session and returns its id.
   *
   * <p>Skills are stored as ids, not keys, matching the {@code skills_required UUID[]} column — a
   * key renamed later would otherwise leave old sessions referencing something that no longer
   * exists.
   */
  public UUID insertSession(
      UUID userId,
      String channel,
      String locale,
      String detectedCountry,
      String detectedCity,
      String detectedLanguage,
      String intent,
      UUID categoryId,
      UUID subcategoryId,
      String urgency,
      UUID[] skillIds,
      String recommendedAction,
      String safetyFlagsJson,
      String promptVersion,
      String modelName,
      Integer tokensIn,
      Integer tokensOut,
      Long costMinor,
      Integer latencyMs) {
    return jdbc.queryForObject(
        "INSERT INTO ai_sessions (user_id, channel, locale, detected_country, detected_city,"
            + " detected_language, intent, category_id, subcategory_id, urgency, skills_required,"
            + " recommended_action, safety_flags, prompt_version, model_name, tokens_in, tokens_out,"
            + " cost_minor, latency_ms)"
            + " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?, ?, ?, ?, ?)"
            + " RETURNING id",
        UUID.class,
        userId,
        channel,
        locale,
        detectedCountry,
        detectedCity,
        detectedLanguage,
        intent,
        categoryId,
        subcategoryId,
        urgency,
        skillIds,
        recommendedAction,
        safetyFlagsJson,
        promptVersion,
        modelName,
        tokensIn,
        tokensOut,
        costMinor,
        latencyMs);
  }

  /**
   * Appends a message.
   *
   * <p>{@code created_at} takes the column default. Supplying it from the application would let a
   * clock-skewed instance write a row outside the partition range it belongs in — and with a
   * partitioned table that is not a slow query, it is a failed insert.
   */
  public void insertMessage(UUID sessionId, String role, String content, String contentRedacted) {
    jdbc.update(
        "INSERT INTO ai_messages (session_id, role, content, content_redacted) VALUES (?, ?, ?, ?)",
        sessionId,
        role,
        content,
        contentRedacted);
  }

  /** Session ids for a user, newest first, so a support view has an entry point. */
  public int countForUser(UUID userId) {
    Integer count =
        jdbc.queryForObject(
            "SELECT COUNT(*) FROM ai_sessions WHERE user_id = ?", Integer.class, userId);
    return count == null ? 0 : count;
  }

  /**
   * Skill keys to ids.
   *
   * <p>Returns a map rather than a list so a caller can tell "this skill does not exist" from "this
   * skill was not requested", and so a key the model invented is dropped rather than silently
   * becoming a null.
   */
  public Map<String, UUID> skillIdsByKey(Collection<String> keys) {
    if (keys == null || keys.isEmpty()) {
      return Map.of();
    }
    String placeholders = String.join(",", java.util.Collections.nCopies(keys.size(), "?"));
    Map<String, UUID> ids = new HashMap<>();
    jdbc.query(
        "SELECT key, id FROM skills WHERE key IN (" + placeholders + ")",
        rs -> {
          ids.put(rs.getString("key"), rs.getObject("id", UUID.class));
        },
        keys.toArray());
    return ids;
  }

  /** Subcategory lookup by key, so the intake can store the id the model only named. */
  public UUID subcategoryIdByKey(String key) {
    if (key == null || key.isBlank()) {
      return null;
    }
    return jdbc
        .query(
            "SELECT id FROM subcategories WHERE key = ?",
            (rs, rowNum) -> rs.getObject("id", UUID.class),
            key)
        .stream()
        .findFirst()
        .orElse(null);
  }
}
