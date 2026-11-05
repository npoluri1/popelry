package com.popelry.platform.compliance.emergency;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.popelry.platform.common.audit.AuditRepository;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * Per-country emergency-number verification (Stage 9, item E5).
 *
 * <p>A wrong emergency number is one of the few values in this system that can hurt someone
 * physically, so it is the one value that is never allowed to drift quietly. {@code country_config}
 * stores the numbers; this service checks them against {@link EmergencyNumberReference} — a
 * maintained source that lives outside the database — and stamps {@code emergency_verified}, {@code
 * emergency_verified_at}, {@code emergency_verified_by} and {@code emergency_source} only when the
 * stored value agrees with it.
 *
 * <p>Three rules the implementation is built around:
 *
 * <ol>
 *   <li><b>Verification is earned, never assumed.</b> A row whose numbers differ from the reference
 *       is marked <em>un</em>verified by a reconcile, whatever it said before. The verification
 *       columns record a fact about a comparison, not an opinion about a row.
 *   <li><b>The reference is not read from the row it checks.</b> Deriving the expected numbers from
 *       {@code country_config} would make every row agree with itself.
 *   <li><b>Every reconcile is audited.</b> {@code audit_logs} is append-only, so "who confirmed the
 *       ambulance number, and when" survives as a record rather than as tribal knowledge.
 * </ol>
 *
 * <p>Reads are cheap and stateless, so {@link #status()} can back a dashboard; {@link
 * #reconcile(UUID, String)} is the write and is the only thing that stamps a verification.
 */
@Service
public class EmergencyNumberService {

  private static final Logger log = LoggerFactory.getLogger(EmergencyNumberService.class);

  private static final String SELECT_ROWS =
      "SELECT country_code, emergency_numbers::text AS numbers, emergency_verified,"
          + " emergency_verified_at, emergency_verified_by, emergency_source"
          + " FROM country_config ORDER BY country_code";

  private static final String UPDATE_MATCH =
      "UPDATE country_config SET emergency_verified = TRUE, emergency_verified_at = ?,"
          + " emergency_verified_by = ?, emergency_source = ? WHERE country_code = ?";

  private static final String UPDATE_UNVERIFIED =
      "UPDATE country_config SET emergency_verified = FALSE, emergency_verified_at = NULL,"
          + " emergency_verified_by = NULL, emergency_source = NULL WHERE country_code = ?"
          + " AND (emergency_verified IS TRUE OR emergency_verified_at IS NOT NULL"
          + " OR emergency_verified_by IS NOT NULL OR emergency_source IS NOT NULL)";

  private final JdbcTemplate jdbc;
  private final ObjectMapper mapper;
  private final EmergencyNumberReference reference;
  private final AuditRepository audit;

  public EmergencyNumberService(
      JdbcTemplate jdbc,
      ObjectMapper mapper,
      EmergencyNumberReference reference,
      AuditRepository audit) {
    this.jdbc = jdbc;
    this.mapper = mapper;
    this.reference = reference;
    this.audit = audit;
  }

  /** One country's numbers, how they compare with the reference, and their verification state. */
  public record CountryStatus(
      String countryCode,
      Map<String, String> databaseNumbers,
      Map<String, String> referenceNumbers,
      String referenceSource,
      String lastChecked,
      boolean coveredByReference,
      boolean matchesReference,
      boolean verified,
      Instant verifiedAt,
      String verifiedBy,
      String verificationSource) {}

  /** The whole picture: how many countries, how many agree, how many are marked verified. */
  public record Report(
      Instant generatedAt,
      String referenceRevision,
      int countries,
      int matching,
      int verified,
      List<CountryStatus> statuses) {}

  /** Compares every country with the reference. Reads only — nothing is stamped. */
  public Report status() {
    return build(readRows(), null, false);
  }

  /**
   * Re-stamps verification for every country against the reference.
   *
   * <p>Matching rows become verified with the reference's source and the actor's id; everything
   * else — a mismatch, a country the reference does not cover — becomes unverified. The audit row
   * is written after the updates and records the outcome, not the attempt.
   */
  public Report reconcile(UUID actorUserId, String actorRole) {
    List<Row> rows = readRows();
    Report report = build(rows, actorUserId, true);

    audit.record(
        actorUserId,
        actorRole,
        "EMERGENCY_NUMBERS_RECONCILED",
        "country_config",
        null,
        null,
        "{\"matching\":"
            + report.matching()
            + ",\"verified\":"
            + report.verified()
            + ",\"countries\":"
            + report.countries()
            + "}",
        "reconciled against " + reference.document(),
        null,
        null,
        null);

    log.info(
        "emergency numbers reconciled: {} countries, {} matching the reference, {} verified",
        report.countries(),
        report.matching(),
        report.verified());
    return report;
  }

  // ------------------------------------------------------------------ internals

  private record Row(
      String countryCode,
      Map<String, String> numbers,
      boolean verified,
      Instant verifiedAt,
      String verifiedBy,
      String verificationSource) {}

  private List<Row> readRows() {
    return jdbc.query(
        SELECT_ROWS,
        (rs, rowNum) ->
            new Row(
                rs.getString("country_code"),
                readNumbers(rs.getString("numbers")),
                rs.getBoolean("emergency_verified"),
                rs.getTimestamp("emergency_verified_at") == null
                    ? null
                    : rs.getTimestamp("emergency_verified_at").toInstant(),
                rs.getString("emergency_verified_by"),
                rs.getString("emergency_source")));
  }

  private Map<String, String> readNumbers(String json) {
    if (json == null || json.isBlank()) return Map.of();
    try {
      Map<String, String> parsed =
          mapper.readValue(json, new TypeReference<Map<String, String>>() {});
      return parsed == null ? Map.of() : parsed;
    } catch (Exception e) {
      // Unparseable numbers are treated as an empty map, which cannot equal the
      // reference: a value nobody can read is not a value anybody confirmed.
      log.error("country_config emergency numbers are not valid JSON: {}", e.getMessage());
      return Map.of();
    }
  }

  private Report build(List<Row> rows, UUID actorUserId, boolean stamp) {
    Instant now = Instant.now();
    List<CountryStatus> statuses = new ArrayList<>();
    int matching = 0;
    int verified = 0;

    for (Row row : rows) {
      EmergencyNumberReference.CountryReference expected = reference.country(row.countryCode());
      boolean covered = expected != null;
      boolean matches = covered && row.numbers().equals(expected.numbers());

      if (matches) matching++;

      boolean nowVerified = covered && matches;
      if (stamp) {
        if (nowVerified) {
          jdbc.update(
              UPDATE_MATCH,
              java.sql.Timestamp.from(now),
              actorUserId == null ? "system" : actorUserId.toString(),
              expected.source(),
              row.countryCode());
        } else {
          jdbc.update(UPDATE_UNVERIFIED, row.countryCode());
        }
      } else {
        nowVerified = row.verified() && matches;
      }
      if (nowVerified) verified++;

      statuses.add(
          new CountryStatus(
              row.countryCode(),
              row.numbers(),
              covered ? expected.numbers() : Map.of(),
              covered ? expected.source() : null,
              covered ? expected.lastChecked() : null,
              covered,
              matches,
              nowVerified,
              nowVerified ? now : row.verifiedAt(),
              nowVerified
                  ? (actorUserId == null ? "system" : actorUserId.toString())
                  : row.verifiedBy(),
              nowVerified && covered ? expected.source() : null));
    }

    return new Report(now, reference.revision(), statuses.size(), matching, verified, statuses);
  }
}
