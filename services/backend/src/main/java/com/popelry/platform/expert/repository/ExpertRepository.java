package com.popelry.platform.expert.repository;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/**
 * Supply-side persistence.
 *
 * <p>{@code JdbcTemplate}, as everywhere else in this service: expert profiles are wide and
 * shallow, and every read here is a projection rather than an object graph. The one place that
 * matters is search — it joins skills and languages to filter, and an entity-mapped version would
 * issue a query per candidate to decide whether to show it.
 *
 * <p>All writes are explicit statements. {@code replaceSkills} and {@code replaceLanguages} are
 * delete-then-insert inside the caller's transaction, which makes "the expert's skills are exactly
 * this set" true after the call rather than depending on which rows the client remembered to send.
 */
@Repository
public class ExpertRepository {

  private final JdbcTemplate jdbc;

  public ExpertRepository(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  // ------------------------------------------------------------------- experts

  /**
   * Creates the expert row for a user, or returns the existing one.
   *
   * <p>Idempotent because it is called from two places that can both be the first: role assignment
   * during registration, and the expert's first save of their profile. A plain insert would make
   * the second one a 500 on a unique violation.
   */
  public UUID ensureExpert(UUID userId, String countryCode, UUID cityId, String currency) {
    return jdbc.queryForObject(
        "INSERT INTO experts (user_id, country_code, city_id, currency)"
            + " VALUES (?, ?, ?, ?)"
            + " ON CONFLICT (user_id) DO UPDATE SET updated_at = now()"
            + " RETURNING id",
        UUID.class,
        userId,
        countryCode,
        cityId,
        currency);
  }

  public Optional<ExpertRow> findByUserId(UUID userId) {
    return one("SELECT " + EXPERT_COLUMNS + " FROM experts WHERE user_id = ?", userId);
  }

  public Optional<ExpertRow> findById(UUID expertId) {
    return one("SELECT " + EXPERT_COLUMNS + " FROM experts WHERE id = ?", expertId);
  }

  /** Updates the fields the expert owns. Null means "leave alone", which is what a PATCH means. */
  public int updateProfile(
      UUID expertId,
      Integer experienceYears,
      UUID cityId,
      String pricingModel,
      Long pricePerMinuteMinor,
      Long fixedPriceMinor,
      String status) {
    return jdbc.update(
        "UPDATE experts SET experience_years = COALESCE(?, experience_years),"
            + " city_id = COALESCE(?, city_id),"
            + " pricing_model = COALESCE(?, pricing_model),"
            + " price_per_minute_minor = COALESCE(?, price_per_minute_minor),"
            + " fixed_price_minor = COALESCE(?, fixed_price_minor),"
            + " status = COALESCE(?, status)"
            + " WHERE id = ?",
        experienceYears,
        cityId,
        pricingModel,
        pricePerMinuteMinor,
        fixedPriceMinor,
        status,
        expertId);
  }

  public int setVerificationStatus(UUID expertId, String status) {
    return jdbc.update("UPDATE experts SET verification_status = ? WHERE id = ?", status, expertId);
  }

  /** Publication is a timestamp, so "published at" and "is published" cannot disagree. */
  public int setPublished(UUID expertId, Instant publishedAt) {
    return jdbc.update(
        "UPDATE experts SET profile_published_at = ? WHERE id = ?",
        toTimestamp(publishedAt),
        expertId);
  }

  // -------------------------------------------------------- profile translations

  /** Headline and bio per locale. The profile is translated, not the expert. */
  public void upsertTranslation(UUID expertId, String locale, String headline, String bio) {
    jdbc.update(
        "INSERT INTO expert_translations (expert_id, locale, headline, bio) VALUES (?, ?, ?, ?)"
            + " ON CONFLICT (expert_id, locale) DO UPDATE SET headline = EXCLUDED.headline,"
            + " bio = EXCLUDED.bio",
        expertId,
        locale,
        headline,
        bio);
  }

  public List<ProfileTranslationRow> translations(UUID expertId) {
    return jdbc.query(
        "SELECT locale, headline, bio FROM expert_translations WHERE expert_id = ?"
            + " ORDER BY locale",
        (rs, rowNum) ->
            new ProfileTranslationRow(
                rs.getString("locale"), rs.getString("headline"), rs.getString("bio")),
        expertId);
  }

  public Optional<ProfileTranslationRow> translation(UUID expertId, String locale) {
    return jdbc
        .query(
            "SELECT locale, headline, bio FROM expert_translations WHERE expert_id = ? AND locale = ?",
            (rs, rowNum) ->
                new ProfileTranslationRow(
                    rs.getString("locale"), rs.getString("headline"), rs.getString("bio")),
            expertId,
            locale)
        .stream()
        .findFirst();
  }

  // ---------------------------------------------------------------- skills

  /**
   * Replaces the expert's skill set.
   *
   * <p>Delete-then-insert, not a diff. A diff has to decide what to do with a skill the expert
   * removed and re-added, and either choice is surprising; replacing makes the request the whole
   * truth, which is what a form submission is.
   */
  public void replaceSkills(UUID expertId, Map<UUID, Integer> proficiencyBySkill) {
    jdbc.update("DELETE FROM expert_skills WHERE expert_id = ?", expertId);
    if (proficiencyBySkill.isEmpty()) {
      return;
    }
    jdbc.batchUpdate(
        "INSERT INTO expert_skills (expert_id, skill_id, proficiency_level) VALUES (?, ?, ?)",
        proficiencyBySkill.entrySet().stream()
            .map(entry -> new Object[] {expertId, entry.getKey(), entry.getValue()})
            .toList());
  }

  public List<ExpertSkillRow> skills(UUID expertId) {
    return jdbc.query(
        "SELECT es.skill_id, s.key, s.name_key, es.proficiency_level"
            + " FROM expert_skills es JOIN skills s ON s.id = es.skill_id"
            + " WHERE es.expert_id = ? ORDER BY s.key",
        (rs, rowNum) ->
            new ExpertSkillRow(
                rs.getObject("skill_id", UUID.class),
                rs.getString("key"),
                rs.getString("name_key"),
                rs.getInt("proficiency_level")),
        expertId);
  }

  // -------------------------------------------------------------- languages

  public void replaceLanguages(UUID expertId, Map<String, String> fluencyByLanguage) {
    jdbc.update("DELETE FROM expert_languages WHERE expert_id = ?", expertId);
    if (fluencyByLanguage.isEmpty()) {
      return;
    }
    jdbc.batchUpdate(
        "INSERT INTO expert_languages (expert_id, language_code, fluency) VALUES (?, ?, ?)",
        fluencyByLanguage.entrySet().stream()
            .map(entry -> new Object[] {expertId, entry.getKey(), entry.getValue()})
            .toList());
  }

  public List<ExpertLanguageRow> languages(UUID expertId) {
    return jdbc.query(
        "SELECT el.language_code, l.name, l.native_name, el.fluency"
            + " FROM expert_languages el JOIN languages l ON l.code = el.language_code"
            + " WHERE el.expert_id = ? ORDER BY l.name",
        (rs, rowNum) ->
            new ExpertLanguageRow(
                rs.getString("language_code"),
                rs.getString("name"),
                rs.getString("native_name"),
                rs.getString("fluency")),
        expertId);
  }

  /** Active languages, so the client offers a closed set rather than free text. */
  public List<String> activeLanguageCodes() {
    return jdbc.queryForList(
        "SELECT code FROM languages WHERE is_active ORDER BY code", String.class);
  }

  public boolean skillExists(UUID skillId) {
    return Boolean.TRUE.equals(
        jdbc.queryForObject(
            "SELECT EXISTS (SELECT 1 FROM skills WHERE id = ?)", Boolean.class, skillId));
  }

  // -------------------------------------------------------------- documents

  public UUID insertDocument(
      UUID expertId,
      String docType,
      String storageKey,
      String originalFilename,
      String mimeType,
      Long sizeBytes,
      String checksum,
      Instant expiresAt) {
    UUID id = UUID.randomUUID();
    jdbc.update(
        "INSERT INTO expert_documents (id, expert_id, doc_type, storage_key, original_filename,"
            + " mime_type, size_bytes, checksum, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        id,
        expertId,
        docType,
        storageKey,
        originalFilename,
        mimeType,
        sizeBytes,
        checksum,
        toTimestamp(expiresAt));
    return id;
  }

  public List<DocumentRow> documents(UUID expertId) {
    return jdbc.query(
        "SELECT id, doc_type, original_filename, mime_type, scan_status, expires_at, uploaded_at"
            + " FROM expert_documents WHERE expert_id = ? ORDER BY uploaded_at DESC",
        (rs, rowNum) ->
            new DocumentRow(
                rs.getObject("id", UUID.class),
                rs.getString("doc_type"),
                rs.getString("original_filename"),
                rs.getString("mime_type"),
                rs.getString("scan_status"),
                toInstant(rs, "expires_at"),
                toInstant(rs, "uploaded_at")),
        expertId);
  }

  /** The storage key is never exposed by a read endpoint; only this lookup returns it. */
  public Optional<String> storageKey(UUID documentId, UUID expertId) {
    return jdbc
        .query(
            "SELECT storage_key FROM expert_documents WHERE id = ? AND expert_id = ?",
            (rs, rowNum) -> rs.getString("storage_key"),
            documentId,
            expertId)
        .stream()
        .findFirst();
  }

  // ---------------------------------------------------------- verifications

  /**
   * Opens a verification case, reusing an open one.
   *
   * <p>Two pending cases for the same expert and type is two reviewers doing the same work and two
   * contradictory decisions waiting to happen.
   */
  public UUID openVerification(UUID expertId, String verificationType, String evidenceJson) {
    Optional<UUID> existing =
        jdbc
            .query(
                "SELECT id FROM expert_verifications WHERE expert_id = ? AND verification_type = ?"
                    + " AND status = 'PENDING' ORDER BY created_at LIMIT 1",
                (rs, rowNum) -> rs.getObject("id", UUID.class),
                expertId,
                verificationType)
            .stream()
            .findFirst();
    if (existing.isPresent()) {
      jdbc.update(
          "UPDATE expert_verifications SET evidence = COALESCE(?::jsonb, evidence) WHERE id = ?",
          evidenceJson,
          existing.get());
      return existing.get();
    }

    UUID id = UUID.randomUUID();
    jdbc.update(
        "INSERT INTO expert_verifications (id, expert_id, verification_type, status, evidence)"
            + " VALUES (?, ?, ?, 'PENDING', ?::jsonb)",
        id,
        expertId,
        verificationType,
        evidenceJson);
    return id;
  }

  /**
   * Claims a pending case for a reviewer.
   *
   * <p>{@code WHERE claimed_by IS NULL} makes the claim atomic. Two reviewers clicking at the same
   * moment produce one winner and one no-op, rather than both believing they own the case.
   */
  public boolean claimVerification(UUID verificationId, UUID reviewerId) {
    return jdbc.update(
            "UPDATE expert_verifications SET claimed_by = ?, claimed_at = now()"
                + " WHERE id = ? AND status = 'PENDING' AND claimed_by IS NULL",
            reviewerId,
            verificationId)
        > 0;
  }

  public boolean decideVerification(
      UUID verificationId, String status, UUID reviewerId, String notes, Instant expiresAt) {
    return jdbc.update(
            "UPDATE expert_verifications SET status = ?, verified_by = ?, verified_at = now(),"
                + " notes = ?, expires_at = ? WHERE id = ? AND status = 'PENDING'",
            status,
            reviewerId,
            notes,
            toTimestamp(expiresAt),
            verificationId)
        > 0;
  }

  public Optional<VerificationRow> verification(UUID verificationId) {
    return jdbc
        .query(
            "SELECT id, expert_id, verification_type, status, verified_by, claimed_by, notes FROM"
                + " expert_verifications WHERE id = ?",
            (rs, rowNum) ->
                new VerificationRow(
                    rs.getObject("id", UUID.class),
                    rs.getObject("expert_id", UUID.class),
                    rs.getString("verification_type"),
                    rs.getString("status"),
                    rs.getObject("verified_by", UUID.class),
                    rs.getObject("claimed_by", UUID.class),
                    rs.getString("notes")),
            verificationId)
        .stream()
        .findFirst();
  }

  /**
   * The review queue.
   *
   * <p>Ordered oldest first and filtered to unclaimed by default. A queue ordered newest-first is a
   * queue where the oldest case is never reviewed — and the expert who submitted it is the one who
   * has been waiting longest.
   */
  public List<VerificationQueueRow> verificationQueue(boolean includeClaimed, int limit) {
    return jdbc.query(
        "SELECT v.id, v.expert_id, v.verification_type, v.status, v.claimed_by, v.created_at,"
            + " e.country_code"
            + " FROM expert_verifications v JOIN experts e ON e.id = v.expert_id"
            + " WHERE v.status = 'PENDING' AND (? OR v.claimed_by IS NULL)"
            + " ORDER BY v.created_at LIMIT ?",
        (rs, rowNum) ->
            new VerificationQueueRow(
                rs.getObject("id", UUID.class),
                rs.getObject("expert_id", UUID.class),
                rs.getString("verification_type"),
                rs.getString("status"),
                rs.getObject("claimed_by", UUID.class),
                toInstant(rs, "created_at"),
                rs.getString("country_code")),
        includeClaimed,
        limit);
  }

  /** Approved cases for one expert, which is what the publication gate reads. */
  public List<String> approvedVerificationTypes(UUID expertId) {
    return jdbc.queryForList(
        "SELECT DISTINCT verification_type FROM expert_verifications"
            + " WHERE expert_id = ? AND status = 'APPROVED'"
            + " AND (expires_at IS NULL OR expires_at > now())",
        String.class,
        expertId);
  }

  // ------------------------------------------------------------ availability

  public UUID insertAvailability(
      UUID expertId,
      String kind,
      Short dayOfWeek,
      LocalTime startTime,
      LocalTime endTime,
      String timezone,
      LocalDate validFrom,
      LocalDate validTo) {
    UUID id = UUID.randomUUID();
    jdbc.update(
        "INSERT INTO expert_availability (id, expert_id, kind, day_of_week, start_time, end_time,"
            + " timezone, valid_from, valid_to) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        id,
        expertId,
        kind,
        dayOfWeek,
        startTime,
        endTime,
        timezone,
        validFrom,
        validTo);
    return id;
  }

  public List<AvailabilityRow> availability(UUID expertId) {
    return jdbc.query(
        "SELECT id, kind, day_of_week, start_time, end_time, timezone, valid_from, valid_to, is_active"
            + " FROM expert_availability WHERE expert_id = ? AND is_active"
            + " ORDER BY day_of_week NULLS LAST, start_time",
        (rs, rowNum) ->
            new AvailabilityRow(
                rs.getObject("id", UUID.class),
                rs.getString("kind"),
                rs.getObject("day_of_week", Short.class),
                rs.getObject("start_time", LocalTime.class),
                rs.getObject("end_time", LocalTime.class),
                rs.getString("timezone"),
                rs.getObject("valid_from", LocalDate.class),
                rs.getObject("valid_to", LocalDate.class),
                rs.getBoolean("is_active")),
        expertId);
  }

  /** Soft delete: a booking already made against a withdrawn slot must still explain itself. */
  public boolean deactivateAvailability(UUID expertId, UUID slotId) {
    return jdbc.update(
            "UPDATE expert_availability SET is_active = FALSE WHERE id = ? AND expert_id = ?",
            slotId,
            expertId)
        > 0;
  }

  public boolean hasActiveSlot(UUID expertId) {
    return Boolean.TRUE.equals(
        jdbc.queryForObject(
            "SELECT EXISTS (SELECT 1 FROM expert_availability WHERE expert_id = ? AND is_active)",
            Boolean.class,
            expertId));
  }

  // -------------------------------------------------- AVAILABLE_NOW presence

  /**
   * Asserts presence until an expiry.
   *
   * <p>The expiry is written in the same statement as the flag, so there is no window where the
   * flag is true and the deadline is unset. That window is what makes "available now" quietly
   * wrong.
   */
  public int setPresence(UUID expertId, boolean available, Instant until) {
    return jdbc.update(
        "UPDATE experts SET is_available_now = ?, available_until = ?, presence_updated_at = now()"
            + " WHERE id = ?",
        available,
        toTimestamp(available ? until : null),
        expertId);
  }

  /**
   * Clears presence that has expired.
   *
   * <p>Returns the number of experts flipped offline so the caller can log it. A sweep that reports
   * "0 rows" every run and is silently broken is indistinguishable from a sweep where nobody has
   * gone offline.
   */
  public int sweepExpiredPresence() {
    return jdbc.update(
        "UPDATE experts SET is_available_now = FALSE, available_until = NULL"
            + " WHERE is_available_now AND (available_until IS NULL OR available_until <= now())");
  }

  /**
   * Re-asserts presence for the demo supply (V7/V15).
   *
   * <p>The demo experts claim a two-hour window at migration time, and it expires by design —
   * "exactly how the live flag behaves in production", says V7. But nothing in a showcase stack
   * re-claims it, so a stack older than two hours answers the available-now query with an empty
   * list and every client falls back to its bundled seed, which is the bug that reads as "chat,
   * audio and video do nothing". This re-asserts the window; it is called only by the demo
   * presence refresher, and never touches real experts — production presence is claimed by the
   * expert through {@code /v1/experts/me/presence}, never by a timer.
   */
  public int refreshDemoPresence(java.time.Instant until) {
    return jdbc.update(
        """
        UPDATE experts e
        SET is_available_now = TRUE,
            available_until = ?,
            presence_updated_at = now()
        FROM users u
        WHERE u.id = e.user_id
          AND u.email::text LIKE 'expert%@demo.popelry.in'
          AND e.status = 'ACTIVE'
          AND e.verification_status = 'VERIFIED'
          AND e.profile_published_at IS NOT NULL
        """,
        toTimestamp(until));
  }

  // -------------------------------------------------------------- trust score

  public void saveTrustScore(UUID expertId, double score, int version, String componentsJson) {
    jdbc.update(
        "INSERT INTO expert_trust_scores (expert_id, score, score_version, components)"
            + " VALUES (?, ?, ?, ?::jsonb)"
            + " ON CONFLICT (expert_id) DO UPDATE SET score = EXCLUDED.score,"
            + " score_version = EXCLUDED.score_version, components = EXCLUDED.components,"
            + " computed_at = now()",
        expertId,
        score,
        version,
        componentsJson);
  }

  public Optional<TrustScoreRow> trustScore(UUID expertId) {
    return jdbc
        .query(
            "SELECT score, score_version, components::text AS components, computed_at"
                + " FROM expert_trust_scores WHERE expert_id = ?",
            (rs, rowNum) ->
                new TrustScoreRow(
                    rs.getBigDecimal("score").doubleValue(),
                    rs.getInt("score_version"),
                    rs.getString("components"),
                    toInstant(rs, "computed_at")),
            expertId)
        .stream()
        .findFirst();
  }

  // -------------------------------------------------------------------- search

  /**
   * Published, verified experts matching the filters.
   *
   * <p>Three predicates are non-negotiable and are all here rather than left to the caller: {@code
   * status = 'ACTIVE'}, {@code verification_status = 'VERIFIED'}, and {@code profile_published_at
   * IS NOT NULL}. An expert who has not published is not discoverable — that is the exit gate for
   * this stage, and it is enforced at the query so no endpoint can forget it.
   *
   * <p>Distinct because the joins to skills and languages multiply rows: an expert with five skills
   * matching two filters would otherwise appear twice in a list of ten and look like a duplicate
   * account.
   */
  public List<SearchRow> search(
      String countryCode,
      UUID categoryId,
      UUID skillId,
      String languageCode,
      boolean availableNowOnly,
      Long priceMaxMinor,
      Double minRating,
      int limit,
      int offset) {
    return jdbc.query(
        "SELECT DISTINCT e.id, e.user_id, e.country_code, e.city_id, e.experience_years,"
            + " e.verification_status, e.pricing_model, e.price_per_minute_minor,"
            + " e.fixed_price_minor, e.currency, e.rating_avg, e.rating_count,"
            // The card shows the same counters the trust score is built from, so the UI cannot
            // disagree with the ranking. Both are columns on `experts`; nothing is derived in the
            // client, where it would drift from the server's definition.
            + " e.response_rate, e.repeat_customer_rate, e.cancellation_rate, p.display_name,"
            + " e.completed_consultations, e.is_available_now, e.profile_published_at,"
            // The availability expression is computed here rather than in ORDER BY because
            // PostgreSQL requires every ORDER BY expression of a SELECT DISTINCT to appear in the
            // target list — and an expert with five matching skills joins to five rows, so DISTINCT
            // is not optional. It is also the honest value: the stored flag is only cleared by a
            // scheduled sweep, so between the expiry and the sweep the flag lies.
            + " (e.is_available_now AND (e.available_until IS NULL OR e.available_until > now()))"
            + "   AS available_live,"
            + " COALESCE(t.score, 0) AS trust_score"
            + " FROM experts e"
            + " LEFT JOIN expert_trust_scores t ON t.expert_id = e.id"
            // The name lives on the account, not on the expert row, because one person has one
            // display name across every role they hold.
            + " LEFT JOIN user_profiles p ON p.user_id = e.user_id"
            + " WHERE e.status = 'ACTIVE' AND e.verification_status = 'VERIFIED'"
            + " AND e.profile_published_at IS NOT NULL"
            + " AND (?::text IS NULL OR e.country_code = ?::text)"
            + " AND (?::uuid IS NULL OR EXISTS ("
            + "   SELECT 1 FROM expert_skills es JOIN skills s ON s.id = es.skill_id"
            + "   WHERE es.expert_id = e.id AND (?::uuid IS NULL OR s.id = ?::uuid)"
            + "     AND (?::uuid IS NULL OR s.category_id = ?::uuid)))"
            + " AND (?::text IS NULL OR EXISTS ("
            + "   SELECT 1 FROM expert_languages el WHERE el.expert_id = e.id"
            + "     AND el.language_code = ?::text))"
            + " AND (NOT ? OR (e.is_available_now"
            + "   AND (e.available_until IS NULL OR e.available_until > now())))"
            + " AND (?::bigint IS NULL OR e.price_per_minute_minor IS NULL"
            + "   OR e.price_per_minute_minor <= ?::bigint)"
            + " AND (?::numeric IS NULL OR e.rating_avg >= ?::numeric)"
            + " ORDER BY available_live DESC, trust_score DESC, e.rating_avg DESC, e.id"
            + " LIMIT ? OFFSET ?",
        (rs, rowNum) ->
            new SearchRow(
                rs.getObject("id", UUID.class),
                rs.getObject("user_id", UUID.class),
                rs.getString("country_code"),
                rs.getObject("city_id", UUID.class),
                rs.getInt("experience_years"),
                rs.getString("verification_status"),
                rs.getString("pricing_model"),
                rs.getObject("price_per_minute_minor", Long.class),
                rs.getObject("fixed_price_minor", Long.class),
                rs.getString("currency"),
                rs.getBigDecimal("rating_avg").doubleValue(),
                rs.getInt("rating_count"),
                rs.getBigDecimal("response_rate").doubleValue(),
                rs.getBigDecimal("repeat_customer_rate").doubleValue(),
                rs.getBigDecimal("cancellation_rate").doubleValue(),
                rs.getString("display_name"),
                rs.getInt("completed_consultations"),
                rs.getBoolean("available_live"),
                toInstant(rs, "profile_published_at"),
                rs.getBigDecimal("trust_score").doubleValue()),
        countryCode,
        countryCode,
        categoryId == null ? null : categoryId.toString(),
        skillId == null ? null : skillId.toString(),
        skillId == null ? null : skillId.toString(),
        categoryId == null ? null : categoryId.toString(),
        categoryId == null ? null : categoryId.toString(),
        languageCode,
        languageCode,
        availableNowOnly,
        priceMaxMinor,
        priceMaxMinor,
        minRating,
        minRating,
        limit,
        offset);
  }

  /**
   * Everyone eligible to be matched, for the ranking engine.
   *
   * <p>A wider net than {@link #search}: search is answering "who matches these filters" for a
   * human browsing, while this is answering "who is even a candidate" before ranking scores them.
   * The engine is the thing that decides an order; this decides a pool, and a pool that is too
   * narrow makes the ranking irrelevant.
   *
   * <p>The same three non-negotiable predicates as search: active, verified, published. Returning
   * an unpublished expert here would rank someone who has not agreed to be listed.
   */
  public List<CandidateRow> matchingCandidates(String countryCode, UUID categoryId, int limit) {
    return jdbc.query(
        "SELECT e.id, p.display_name, e.country_code, e.city_id, e.experience_years,"
            + " e.verification_status, e.price_per_minute_minor, e.currency, e.rating_avg,"
            + " e.rating_count, e.response_rate, e.completed_consultations,"
            + " e.repeat_customer_rate, e.cancellation_rate, e.is_available_now,"
            + " (e.is_available_now AND (e.available_until IS NULL OR e.available_until > now()))"
            + "   AS available_live,"
            + " EXISTS (SELECT 1 FROM expert_availability a"
            + "   WHERE a.expert_id = e.id AND a.is_active) AS has_slots,"
            + " COALESCE(t.score, 0) AS trust_score,"
            + " (SELECT et.headline FROM expert_translations et"
            + "   WHERE et.expert_id = e.id AND et.locale = 'en' LIMIT 1) AS headline"
            + " FROM experts e"
            + " LEFT JOIN expert_trust_scores t ON t.expert_id = e.id"
            + " LEFT JOIN user_profiles p ON p.user_id = e.user_id"
            + " WHERE e.status = 'ACTIVE' AND e.verification_status = 'VERIFIED'"
            + " AND e.profile_published_at IS NOT NULL"
            + " AND (?::text IS NULL OR e.country_code = ?::text)"
            + " AND (?::uuid IS NULL OR EXISTS ("
            + "   SELECT 1 FROM expert_skills es JOIN skills s ON s.id = es.skill_id"
            + "   WHERE es.expert_id = e.id AND s.category_id = ?::uuid))"
            + " ORDER BY available_live DESC, COALESCE(t.score, 0) DESC, e.rating_avg DESC, e.id"
            + " LIMIT ?",
        (rs, rowNum) ->
            new CandidateRow(
                rs.getObject("id", UUID.class),
                rs.getString("display_name"),
                rs.getString("country_code"),
                rs.getObject("city_id", UUID.class),
                rs.getInt("experience_years"),
                rs.getString("verification_status"),
                rs.getObject("price_per_minute_minor", Long.class),
                rs.getString("currency"),
                rs.getBigDecimal("rating_avg").doubleValue(),
                rs.getInt("rating_count"),
                rs.getBigDecimal("response_rate").doubleValue(),
                rs.getInt("completed_consultations"),
                rs.getBigDecimal("repeat_customer_rate").doubleValue(),
                rs.getBigDecimal("cancellation_rate").doubleValue(),
                rs.getBoolean("available_live"),
                rs.getBoolean("has_slots"),
                rs.getBigDecimal("trust_score").doubleValue(),
                rs.getString("headline")),
        countryCode,
        countryCode,
        categoryId == null ? null : categoryId.toString(),
        categoryId == null ? null : categoryId.toString(),
        limit);
  }

  /** City names for a batch of ids, so a ranked list can name where each expert is. */
  public java.util.Map<UUID, String> cityNames(Collection<UUID> cityIds) {
    if (cityIds.isEmpty()) {
      return Map.of();
    }
    String placeholders = String.join(",", java.util.Collections.nCopies(cityIds.size(), "?"));
    Map<UUID, String> names = new java.util.HashMap<>();
    jdbc.query(
        "SELECT id, name FROM cities WHERE id IN (" + placeholders + ")",
        rs -> {
          names.put(rs.getObject("id", UUID.class), rs.getString("name"));
        },
        cityIds.toArray());
    return names;
  }

  // ------------------------------------------------------------------ mapping

  /**
   * One column list, used by every read. Selecting {@code *} in some places and an explicit list in
   * others is how a mapper starts reading a column that a later migration renames.
   */
  private static final String EXPERT_COLUMNS =
      "id, user_id, country_code, city_id, experience_years, verification_status, pricing_model,"
          + " price_per_minute_minor, fixed_price_minor, currency, response_rate,"
          + " completed_consultations, repeat_customer_rate, cancellation_rate, rating_avg,"
          + " rating_count, is_available_now, available_until, presence_updated_at,"
          + " profile_published_at, status";

  private Optional<ExpertRow> one(String sql, Object... args) {
    return jdbc
        .query(
            sql,
            (rs, rowNum) ->
                new ExpertRow(
                    rs.getObject("id", UUID.class),
                    rs.getObject("user_id", UUID.class),
                    rs.getString("country_code"),
                    rs.getObject("city_id", UUID.class),
                    rs.getInt("experience_years"),
                    rs.getString("verification_status"),
                    rs.getString("pricing_model"),
                    rs.getObject("price_per_minute_minor", Long.class),
                    rs.getObject("fixed_price_minor", Long.class),
                    rs.getString("currency"),
                    rs.getBigDecimal("response_rate").doubleValue(),
                    rs.getInt("completed_consultations"),
                    rs.getBigDecimal("repeat_customer_rate").doubleValue(),
                    rs.getBigDecimal("cancellation_rate").doubleValue(),
                    rs.getBigDecimal("rating_avg").doubleValue(),
                    rs.getInt("rating_count"),
                    rs.getBoolean("is_available_now"),
                    toInstant(rs, "available_until"),
                    toInstant(rs, "presence_updated_at"),
                    toInstant(rs, "profile_published_at"),
                    rs.getString("status")),
            args)
        .stream()
        .findFirst();
  }

  private static java.sql.Timestamp toTimestamp(Instant instant) {
    return instant == null ? null : java.sql.Timestamp.from(instant);
  }

  private static Instant toInstant(ResultSet rs, String column) throws SQLException {
    java.sql.Timestamp timestamp = rs.getTimestamp(column);
    return timestamp == null ? null : timestamp.toInstant();
  }

  // -------------------------------------------------------------------- rows

  public record ExpertRow(
      UUID id,
      UUID userId,
      String countryCode,
      UUID cityId,
      int experienceYears,
      String verificationStatus,
      String pricingModel,
      Long pricePerMinuteMinor,
      Long fixedPriceMinor,
      String currency,
      double responseRate,
      int completedConsultations,
      double repeatCustomerRate,
      double cancellationRate,
      double ratingAvg,
      int ratingCount,
      boolean availableNow,
      Instant availableUntil,
      Instant presenceUpdatedAt,
      Instant profilePublishedAt,
      String status) {

    /**
     * Whether a claim of availability is still good.
     *
     * <p>The read path re-checks the expiry instead of trusting the flag, because the flag is only
     * cleared by a scheduled sweep. Between a sweep and the expiry, an expert who walked away would
     * still be listed — and the customer is the one who pays for that.
     */
    public boolean availabilityStillValid(Instant now) {
      if (!availableNow) {
        return false;
      }
      return availableUntil == null || availableUntil.isAfter(now);
    }

    public boolean published() {
      return profilePublishedAt != null;
    }
  }

  public record ProfileTranslationRow(String locale, String headline, String bio) {}

  public record ExpertSkillRow(UUID skillId, String key, String nameKey, int proficiencyLevel) {}

  public record ExpertLanguageRow(
      String languageCode, String name, String nativeName, String fluency) {}

  public record DocumentRow(
      UUID id,
      String docType,
      String originalFilename,
      String mimeType,
      String scanStatus,
      Instant expiresAt,
      Instant uploadedAt) {}

  public record VerificationRow(
      UUID id,
      UUID expertId,
      String verificationType,
      String status,
      UUID verifiedBy,
      UUID claimedBy,
      String notes) {}

  public record VerificationQueueRow(
      UUID id,
      UUID expertId,
      String verificationType,
      String status,
      UUID claimedBy,
      Instant createdAt,
      String countryCode) {}

  public record AvailabilityRow(
      UUID id,
      String kind,
      Short dayOfWeek,
      LocalTime startTime,
      LocalTime endTime,
      String timezone,
      LocalDate validFrom,
      LocalDate validTo,
      boolean active) {}

  public record TrustScoreRow(
      double score, int scoreVersion, String componentsJson, Instant computedAt) {}

  /**
   * An expert in the shape the ranking engine consumes.
   *
   * <p>{@code hasSlots} is a separate column rather than derived from the availability list,
   * because the engine scores "has bookable slots" for every candidate and fetching every slot row
   * to answer a boolean is a query per expert.
   */
  public record CandidateRow(
      UUID id,
      String displayName,
      String countryCode,
      UUID cityId,
      int experienceYears,
      String verificationStatus,
      Long pricePerMinuteMinor,
      String currency,
      double ratingAvg,
      int ratingCount,
      double responseRate,
      int completedConsultations,
      double repeatCustomerRate,
      double cancellationRate,
      boolean availableNow,
      boolean hasSlots,
      double trustScore,
      String headline) {}

  public record SearchRow(
      UUID id,
      UUID userId,
      String countryCode,
      UUID cityId,
      int experienceYears,
      String verificationStatus,
      String pricingModel,
      Long pricePerMinuteMinor,
      Long fixedPriceMinor,
      String currency,
      double ratingAvg,
      int ratingCount,
      double responseRate,
      double repeatCustomerRate,
      double cancellationRate,
      String displayName,
      int completedConsultations,
      boolean availableNow,
      Instant profilePublishedAt,
      double trustScore) {}

  /** Skill and language sets for a batch of experts, so a list read is not one query per card. */
  public Map<UUID, List<ExpertSkillRow>> skillsFor(Collection<UUID> expertIds) {
    if (expertIds.isEmpty()) {
      return Map.of();
    }
    String placeholders = String.join(",", java.util.Collections.nCopies(expertIds.size(), "?"));
    Map<UUID, List<ExpertSkillRow>> byExpert = new java.util.HashMap<>();
    jdbc.query(
        "SELECT es.expert_id, es.skill_id, s.key, s.name_key, es.proficiency_level"
            + " FROM expert_skills es JOIN skills s ON s.id = es.skill_id"
            + " WHERE es.expert_id IN ("
            + placeholders
            + ") ORDER BY s.key",
        rs -> {
          UUID expertId = rs.getObject("expert_id", UUID.class);
          byExpert
              .computeIfAbsent(expertId, k -> new java.util.ArrayList<>())
              .add(
                  new ExpertSkillRow(
                      rs.getObject("skill_id", UUID.class),
                      rs.getString("key"),
                      rs.getString("name_key"),
                      rs.getInt("proficiency_level")));
        },
        expertIds.toArray());
    return byExpert;
  }

  public Map<UUID, List<ExpertLanguageRow>> languagesFor(Collection<UUID> expertIds) {
    if (expertIds.isEmpty()) {
      return Map.of();
    }
    String placeholders = String.join(",", java.util.Collections.nCopies(expertIds.size(), "?"));
    Map<UUID, List<ExpertLanguageRow>> byExpert = new java.util.HashMap<>();
    jdbc.query(
        "SELECT el.expert_id, el.language_code, l.name, l.native_name, el.fluency"
            + " FROM expert_languages el JOIN languages l ON l.code = el.language_code"
            + " WHERE el.expert_id IN ("
            + placeholders
            + ") ORDER BY l.name",
        rs -> {
          UUID expertId = rs.getObject("expert_id", UUID.class);
          byExpert
              .computeIfAbsent(expertId, k -> new java.util.ArrayList<>())
              .add(
                  new ExpertLanguageRow(
                      rs.getString("language_code"),
                      rs.getString("name"),
                      rs.getString("native_name"),
                      rs.getString("fluency")));
        },
        expertIds.toArray());
    return byExpert;
  }
}
