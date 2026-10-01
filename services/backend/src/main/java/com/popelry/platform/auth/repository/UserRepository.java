package com.popelry.platform.auth.repository;

import static com.popelry.platform.auth.repository.JdbcSupport.instant;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/**
 * Identity read/write operations.
 *
 * <p>{@code JdbcTemplate} rather than JPA entities, for the same reason {@code CatalogKeysService}
 * uses it: these are a handful of well-understood columns, and mapping entities onto tables that
 * Flyway owns adds a second schema description that can drift. Hibernate runs with {@code ddl-auto:
 * validate}, so an entity here that did not match V1 exactly would fail startup — a real cost for
 * no benefit on an authentication path.
 */
@Repository
public class UserRepository {

  private final JdbcTemplate jdbc;

  public UserRepository(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  // ---------------------------------------------------------------- users

  public Optional<Account> findById(UUID userId) {
    return jdbc
        .query(
            "SELECT id, country_code, email, phone, password_hash, status, email_verified_at,"
                + " phone_verified_at, mfa_enabled, mfa_method, last_login_at, failed_login_count,"
                + " locked_until"
                + " FROM users WHERE id = ? AND deleted_at IS NULL",
            UserRepository::mapAccount,
            userId)
        .stream()
        .findFirst();
  }

  /** Looks up by email or phone within one country, because a user may exist in two markets. */
  public Optional<Account> findByIdentifier(String countryCode, String identifier) {
    return jdbc
        .query(
            "SELECT id, country_code, email, phone, password_hash, status, email_verified_at,"
                + " phone_verified_at, mfa_enabled, mfa_method, last_login_at, failed_login_count,"
                + " locked_until"
                + " FROM users"
                + " WHERE country_code = ? AND deleted_at IS NULL"
                + "   AND (email = ?::citext OR phone = ?)",
            UserRepository::mapAccount,
            countryCode,
            identifier,
            identifier)
        .stream()
        .findFirst();
  }

  public Optional<Account> findByPhone(String countryCode, String phone) {
    return jdbc
        .query(
            "SELECT id, country_code, email, phone, password_hash, status, email_verified_at,"
                + " phone_verified_at, mfa_enabled, mfa_method, last_login_at, failed_login_count,"
                + " locked_until"
                + " FROM users WHERE country_code = ? AND phone = ? AND deleted_at IS NULL",
            UserRepository::mapAccount,
            countryCode,
            phone)
        .stream()
        .findFirst();
  }

  public Optional<Account> findByEmail(String countryCode, String email) {
    return jdbc
        .query(
            "SELECT id, country_code, email, phone, password_hash, status, email_verified_at,"
                + " phone_verified_at, mfa_enabled, mfa_method, last_login_at, failed_login_count,"
                + " locked_until"
                + " FROM users WHERE country_code = ? AND email = ?::citext AND deleted_at IS NULL",
            UserRepository::mapAccount,
            countryCode,
            email)
        .stream()
        .findFirst();
  }

  public boolean emailTaken(String countryCode, String email) {
    Boolean taken =
        jdbc.queryForObject(
            "SELECT EXISTS (SELECT 1 FROM users WHERE country_code = ? AND email = ?::citext"
                + " AND deleted_at IS NULL)",
            Boolean.class,
            countryCode,
            email);
    return Boolean.TRUE.equals(taken);
  }

  public boolean phoneTaken(String countryCode, String phone) {
    Boolean taken =
        jdbc.queryForObject(
            "SELECT EXISTS (SELECT 1 FROM users WHERE country_code = ? AND phone = ?"
                + " AND deleted_at IS NULL)",
            Boolean.class,
            countryCode,
            phone);
    return Boolean.TRUE.equals(taken);
  }

  @Transactional
  public UUID create(
      String countryCode,
      String email,
      String phone,
      String passwordHash,
      String language,
      UUID cityId) {
    UUID id = UUID.randomUUID();
    jdbc.update(
        "INSERT INTO users (id, country_code, email, phone, password_hash, status)"
            + " VALUES (?, ?, ?::citext, ?, ?, 'PENDING')",
        id,
        countryCode,
        email,
        phone,
        passwordHash);
    jdbc.update(
        "INSERT INTO user_profiles (user_id, preferred_language, preferred_city_id)"
            + " VALUES (?, ?, ?)",
        id,
        language,
        cityId);
    return id;
  }

  public void markPhoneVerified(UUID userId) {
    jdbc.update(
        "UPDATE users SET phone_verified_at = now(),"
            + " status = CASE WHEN status = 'PENDING' THEN 'ACTIVE' ELSE status END"
            + " WHERE id = ?",
        userId);
  }

  public void markEmailVerified(UUID userId) {
    jdbc.update(
        "UPDATE users SET email_verified_at = now(),"
            + " status = CASE WHEN status = 'PENDING' THEN 'ACTIVE' ELSE status END"
            + " WHERE id = ?",
        userId);
  }

  public void updatePasswordHash(UUID userId, String passwordHash) {
    jdbc.update(
        "UPDATE users SET password_hash = ?, password_updated_at = now() WHERE id = ?",
        passwordHash,
        userId);
  }

  public void setMfaEnabled(UUID userId, boolean enabled, String method) {
    jdbc.update(
        "UPDATE users SET mfa_enabled = ?, mfa_method = ? WHERE id = ?",
        enabled,
        enabled ? method : null,
        userId);
  }

  /** Clears the failure counter and records the login. Called only after every factor passed. */
  public void recordSuccessfulLogin(UUID userId) {
    jdbc.update(
        "UPDATE users SET last_login_at = now(), failed_login_count = 0, locked_until = NULL"
            + " WHERE id = ?",
        userId);
  }

  /**
   * Increments the failure counter and locks the account once the threshold is reached.
   *
   * <p>Done in one statement so two concurrent failed logins cannot both read the old count and
   * both write {@code n+1}.
   */
  public void recordFailedLogin(UUID userId, int maxFailures, Duration lockDuration) {
    jdbc.update(
        "UPDATE users SET failed_login_count = failed_login_count + 1,"
            + " locked_until = CASE WHEN failed_login_count + 1 >= ?"
            + "   THEN now() + make_interval(secs => ?) ELSE locked_until END"
            + " WHERE id = ?",
        maxFailures,
        (double) lockDuration.toSeconds(),
        userId);
  }

  public void setStatus(UUID userId, String status) {
    jdbc.update("UPDATE users SET status = ? WHERE id = ?", status, userId);
  }

  // ---------------------------------------------------------------- roles

  public List<String> roleCodes(UUID userId) {
    return jdbc.queryForList(
        "SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?",
        String.class,
        userId);
  }

  public List<String> permissionCodes(UUID userId) {
    return jdbc.queryForList(
        "SELECT DISTINCT p.code FROM user_roles ur"
            + " JOIN role_permissions rp ON rp.role_id = ur.role_id"
            + " JOIN permissions p ON p.id = rp.permission_id"
            + " WHERE ur.user_id = ?"
            + " ORDER BY p.code",
        String.class,
        userId);
  }

  /**
   * Permissions granted by a set of role codes.
   *
   * <p>Used by the local dev-token endpoint so a minted token carries the real permission set for
   * its roles rather than an empty one — a token that authenticates but authorizes nothing makes
   * every @PreAuthorize test a false negative.
   */
  public List<String> permissionCodesForRoles(List<String> roleCodes) {
    if (roleCodes == null || roleCodes.isEmpty()) {
      return List.of();
    }
    // Placeholders, never interpolated values.
    String placeholders = String.join(",", java.util.Collections.nCopies(roleCodes.size(), "?"));
    return jdbc.queryForList(
        "SELECT DISTINCT p.code FROM roles r"
            + " JOIN role_permissions rp ON rp.role_id = r.id"
            + " JOIN permissions p ON p.id = rp.permission_id"
            + " WHERE r.code IN ("
            + placeholders
            + ")"
            + " ORDER BY p.code",
        String.class,
        roleCodes.toArray());
  }

  /** Idempotent. Registering twice must not produce two rows for one role. */
  public void assignRole(UUID userId, String roleCode, String countryCode) {
    jdbc.update(
        "INSERT INTO user_roles (user_id, role_id, country_code)"
            + " SELECT ?, r.id, ?::char(2) FROM roles r"
            + " WHERE r.code = ?"
            + "   AND NOT EXISTS (SELECT 1 FROM user_roles ur"
            + "                   WHERE ur.user_id = ? AND ur.role_id = r.id"
            + "                     AND ur.country_code IS NOT DISTINCT FROM ?::char(2))",
        userId,
        countryCode,
        roleCode,
        userId,
        countryCode);
  }

  // ---------------------------------------------------------------- profile

  public Optional<Profile> profile(UUID userId) {
    return jdbc
        .query(
            "SELECT display_name, avatar_url, preferred_language, preferred_city_id, timezone,"
                + " notification_prefs::text AS notification_prefs, onboarding_completed_at"
                + " FROM user_profiles WHERE user_id = ?",
            (rs, rowNum) ->
                new Profile(
                    rs.getString("display_name"),
                    rs.getString("avatar_url"),
                    rs.getString("preferred_language"),
                    JdbcSupport.uuid(rs, "preferred_city_id"),
                    rs.getString("timezone"),
                    rs.getString("notification_prefs"),
                    instant(rs, "onboarding_completed_at")),
            userId)
        .stream()
        .findFirst();
  }

  @Transactional
  public void updateProfile(
      UUID userId,
      String displayName,
      String language,
      UUID cityId,
      String timezone,
      String notificationPrefsJson) {
    jdbc.update(
        "UPDATE user_profiles SET"
            + " display_name = COALESCE(?, display_name),"
            + " preferred_language = COALESCE(?, preferred_language),"
            + " preferred_city_id = COALESCE(?, preferred_city_id),"
            + " timezone = COALESCE(?, timezone),"
            + " notification_prefs = COALESCE(?::jsonb, notification_prefs)"
            + " WHERE user_id = ?",
        displayName,
        language,
        cityId,
        timezone,
        notificationPrefsJson,
        userId);
  }

  public void completeOnboarding(UUID userId) {
    jdbc.update(
        "UPDATE user_profiles SET onboarding_completed_at = now() WHERE user_id = ?", userId);
  }

  // ---------------------------------------------------------------- geography

  public Optional<CountryConfig> countryConfig(String countryCode) {
    return jdbc
        .query(
            "SELECT c.name, c.dial_code, c.is_active, cc.currency, cc.timezone, cc.languages"
                + " FROM countries c JOIN country_config cc ON cc.country_code = c.code"
                + " WHERE c.code = ?",
            (rs, rowNum) -> {
              java.sql.Array languages = rs.getArray("languages");
              return new CountryConfig(
                  rs.getString("name"),
                  rs.getString("dial_code"),
                  rs.getBoolean("is_active"),
                  rs.getString("currency"),
                  rs.getString("timezone"),
                  languages == null ? List.of() : List.of((String[]) languages.getArray()));
            },
            countryCode)
        .stream()
        .findFirst();
  }

  public boolean cityBelongsToCountry(UUID cityId, String countryCode) {
    Boolean ok =
        jdbc.queryForObject(
            "SELECT EXISTS (SELECT 1 FROM cities ci JOIN regions rg ON rg.id = ci.region_id"
                + " WHERE ci.id = ? AND rg.country_code = ? AND ci.is_active)",
            Boolean.class,
            cityId,
            countryCode);
    return Boolean.TRUE.equals(ok);
  }

  // ---------------------------------------------------------------- mapping

  private static Account mapAccount(java.sql.ResultSet rs, int rowNum)
      throws java.sql.SQLException {
    return new Account(
        JdbcSupport.uuid(rs, "id"),
        rs.getString("country_code"),
        rs.getString("email"),
        rs.getString("phone"),
        rs.getString("password_hash"),
        rs.getString("status"),
        instant(rs, "email_verified_at") != null,
        instant(rs, "phone_verified_at") != null,
        rs.getBoolean("mfa_enabled"),
        rs.getString("mfa_method"),
        instant(rs, "last_login_at"),
        rs.getInt("failed_login_count"),
        instant(rs, "locked_until"));
  }

  /** A user row, plus the derived facts login needs. */
  public record Account(
      UUID id,
      String countryCode,
      String email,
      String phone,
      String passwordHash,
      String status,
      boolean emailVerified,
      boolean phoneVerified,
      boolean mfaEnabled,
      String mfaMethod,
      Instant lastLoginAt,
      int failedLoginCount,
      Instant lockedUntil) {

    public boolean isActive() {
      return "ACTIVE".equals(status);
    }

    public boolean isLocked(Instant now) {
      return lockedUntil != null && lockedUntil.isAfter(now);
    }
  }

  public record Profile(
      String displayName,
      String avatarUrl,
      String preferredLanguage,
      UUID preferredCityId,
      String timezone,
      String notificationPrefsJson,
      Instant onboardingCompletedAt) {}

  public record CountryConfig(
      String name,
      String dialCode,
      boolean active,
      String currency,
      String timezone,
      List<String> languages) {}
}
