package com.popelry.platform.catalog.repository;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/**
 * The catalog, read and written as configuration.
 *
 * <p>The point of this module is the non-negotiable in the FSD: *categories and prices are
 * configuration, never code*. That is only true if adding a category is a row, so every read here
 * filters on {@code is_active} rather than hard-coding a list, and every write is a statement
 * rather than a deployment.
 *
 * <p>{@code JdbcTemplate}, as with the rest of the codebase: these are wide-but-shallow rows, and a
 * JPA entity per table would add a second schema description that can drift from Flyway's.
 */
@Repository
public class CatalogRepository {

  private final JdbcTemplate jdbc;

  public CatalogRepository(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  // ------------------------------------------------------------- public reads

  public List<CountryRow> countries() {
    return jdbc.query(
        "SELECT c.code, c.name, c.dial_code, c.default_currency, c.default_timezone, cc.languages,"
            + " cc.payment_provider, cc.emergency_numbers::text AS emergency_numbers"
            + " FROM countries c JOIN country_config cc ON cc.country_code = c.code"
            + " WHERE c.is_active ORDER BY c.name",
        (rs, rowNum) ->
            new CountryRow(
                rs.getString("code"),
                rs.getString("name"),
                rs.getString("dial_code"),
                rs.getString("default_currency"),
                rs.getString("default_timezone"),
                stringArray(rs, "languages"),
                rs.getString("payment_provider"),
                rs.getString("emergency_numbers")),
        new Object[0]);
  }

  public Optional<CountryRow> country(String code) {
    return countries().stream().filter(c -> c.code().equals(code)).findFirst();
  }

  /** Active categories, in display order. A withdrawn category is not a browse option. */
  public List<CategoryRow> categories() {
    return jdbc.query(
        "SELECT id, parent_id, key, icon, sort_order, requires_verification, is_regulated"
            + " FROM categories WHERE is_active ORDER BY sort_order, key",
        CatalogRepository::mapCategory);
  }

  public List<CategoryRow> allCategories() {
    return jdbc.query(
        "SELECT id, parent_id, key, icon, sort_order, requires_verification, is_regulated"
            + " FROM categories ORDER BY sort_order, key",
        CatalogRepository::mapCategory);
  }

  public Optional<CategoryRow> category(UUID id) {
    return one(
        "SELECT id, parent_id, key, icon, sort_order, requires_verification, is_regulated"
            + " FROM categories WHERE id = ?",
        CatalogRepository::mapCategory,
        id);
  }

  public Optional<CategoryRow> categoryByKey(String key) {
    return one(
        "SELECT id, parent_id, key, icon, sort_order, requires_verification, is_regulated"
            + " FROM categories WHERE key = ?",
        CatalogRepository::mapCategory,
        key);
  }

  public List<SubcategoryRow> subcategories() {
    return jdbc.query(
        "SELECT id, category_id, key, sort_order FROM subcategories"
            + " WHERE is_active ORDER BY sort_order, key",
        CatalogRepository::mapSubcategory);
  }

  public Optional<SubcategoryRow> subcategory(UUID id) {
    return one(
        "SELECT id, category_id, key, sort_order FROM subcategories WHERE id = ?",
        CatalogRepository::mapSubcategory,
        id);
  }

  public List<ServiceRow> services() {
    return jdbc.query(
        "SELECT id, subcategory_id, key, description_key, requires_onsite FROM services"
            + " WHERE is_active ORDER BY key",
        CatalogRepository::mapService);
  }

  public Optional<ServiceRow> service(UUID id) {
    return one(
        "SELECT id, subcategory_id, key, description_key, requires_onsite FROM services WHERE id = ?",
        CatalogRepository::mapService,
        id);
  }

  public List<SkillRow> skills() {
    return jdbc.query(
        "SELECT id, key, name_key, category_id FROM skills WHERE is_active ORDER BY key",
        (rs, rowNum) ->
            new SkillRow(
                uuid(rs, "id"),
                rs.getString("key"),
                rs.getString("name_key"),
                uuid(rs, "category_id")),
        new Object[0]);
  }

  public Optional<SkillRow> skill(UUID id) {
    return one(
        "SELECT id, key, name_key, category_id FROM skills WHERE id = ?",
        (rs, rowNum) ->
            new SkillRow(
                uuid(rs, "id"),
                rs.getString("key"),
                rs.getString("name_key"),
                uuid(rs, "category_id")),
        id);
  }

  public List<CityRow> cities(String countryCode) {
    return jdbc.query(
        "SELECT c.id, c.name, r.country_code FROM cities c"
            + " JOIN regions r ON r.id = c.region_id"
            + " WHERE c.is_active AND r.country_code = ? ORDER BY c.name",
        (rs, rowNum) ->
            new CityRow(uuid(rs, "id"), rs.getString("name"), rs.getString("country_code")),
        countryCode);
  }

  // --------------------------------------------------------------- translations

  /** One language's values for a set of keys. Missing keys are simply absent. */
  public Map<String, String> translations(Collection<String> keys, String languageCode) {
    if (keys == null || keys.isEmpty()) {
      return Map.of();
    }
    String placeholders = String.join(",", java.util.Collections.nCopies(keys.size(), "?"));
    Object[] args = new Object[keys.size() + 1];
    int i = 0;
    args[i++] = languageCode;
    for (String key : keys) {
      args[i++] = key;
    }

    Map<String, String> values = new HashMap<>();
    jdbc.query(
        "SELECT key, value FROM translations WHERE language_code = ? AND key IN ("
            + placeholders
            + ")",
        rs -> {
          values.put(rs.getString("key"), rs.getString("value"));
        },
        args);
    return values;
  }

  /**
   * Every value stored for one key, in every language.
   *
   * <p>This is the coverage view an admin needs before editing: setting Hindi without seeing that
   * Telugu is missing is how a catalogue becomes half-translated without anyone deciding to.
   */
  public List<TranslationRow> translationsForKey(String key) {
    return jdbc.query(
        "SELECT language_code, value, version FROM translations WHERE key = ? ORDER BY language_code",
        (rs, rowNum) ->
            new TranslationRow(
                rs.getString("language_code"), rs.getString("value"), rs.getString("version")),
        key);
  }

  /**
   * Whether a city belongs to a country.
   *
   * <p>Enforced on writes rather than trusted from the request: an expert whose city is in another
   * country is discoverable in the wrong market, and the mistake only surfaces when a customer
   * tries to book someone three thousand kilometres away.
   */
  public boolean cityInCountry(UUID cityId, String countryCode) {
    Boolean exists =
        jdbc.queryForObject(
            "SELECT EXISTS (SELECT 1 FROM cities c JOIN regions r ON r.id = c.region_id"
                + " WHERE c.id = ? AND c.is_active AND r.country_code = ?)",
            Boolean.class,
            cityId,
            countryCode);
    return Boolean.TRUE.equals(exists);
  }

  /**
   * The currency configured for a market.
   *
   * <p>Read from {@code country_config} so an expert's prices are denominated the way the market
   * is. A price stored without its currency is a number that means something different in every
   * market.
   */
  public Optional<String> countryCurrency(String countryCode) {
    return jdbc
        .query(
            "SELECT currency FROM country_config WHERE country_code = ?",
            (rs, rowNum) -> rs.getString("currency"),
            countryCode)
        .stream()
        .findFirst();
  }

  /** Languages that have at least one translation, so the client knows what to offer. */
  public List<String> translatedLanguages() {
    return jdbc.queryForList(
        "SELECT DISTINCT language_code FROM translations ORDER BY language_code", String.class);
  }

  // -------------------------------------------------------------- admin writes

  public UUID insertCategory(
      String key,
      String icon,
      int sortOrder,
      boolean requiresVerification,
      boolean isRegulated,
      UUID parentId) {
    UUID id = UUID.randomUUID();
    jdbc.update(
        "INSERT INTO categories (id, parent_id, key, icon, sort_order, requires_verification,"
            + " is_regulated) VALUES (?, ?, ?, ?, ?, ?, ?)",
        id,
        parentId,
        key,
        icon,
        sortOrder,
        requiresVerification,
        isRegulated);
    return id;
  }

  public int updateCategory(
      UUID id,
      String icon,
      Integer sortOrder,
      Boolean requiresVerification,
      Boolean isRegulated,
      Boolean isActive) {
    return jdbc.update(
        "UPDATE categories SET icon = COALESCE(?, icon), sort_order = COALESCE(?, sort_order),"
            + " requires_verification = COALESCE(?, requires_verification),"
            + " is_regulated = COALESCE(?, is_regulated), is_active = COALESCE(?, is_active)"
            + " WHERE id = ?",
        icon,
        sortOrder,
        requiresVerification,
        isRegulated,
        isActive,
        id);
  }

  public UUID insertSubcategory(UUID categoryId, String key, int sortOrder) {
    UUID id = UUID.randomUUID();
    jdbc.update(
        "INSERT INTO subcategories (id, category_id, key, sort_order) VALUES (?, ?, ?, ?)",
        id,
        categoryId,
        key,
        sortOrder);
    return id;
  }

  public int updateSubcategory(UUID id, Integer sortOrder, Boolean isActive) {
    return jdbc.update(
        "UPDATE subcategories SET sort_order = COALESCE(?, sort_order),"
            + " is_active = COALESCE(?, is_active) WHERE id = ?",
        sortOrder,
        isActive,
        id);
  }

  public UUID insertService(
      UUID subcategoryId, String key, String descriptionKey, boolean requiresOnsite) {
    UUID id = UUID.randomUUID();
    jdbc.update(
        "INSERT INTO services (id, subcategory_id, key, description_key, requires_onsite)"
            + " VALUES (?, ?, ?, ?, ?)",
        id,
        subcategoryId,
        key,
        descriptionKey,
        requiresOnsite);
    return id;
  }

  public int updateService(
      UUID id, String descriptionKey, Boolean requiresOnsite, Boolean isActive) {
    return jdbc.update(
        "UPDATE services SET description_key = COALESCE(?, description_key),"
            + " requires_onsite = COALESCE(?, requires_onsite),"
            + " is_active = COALESCE(?, is_active) WHERE id = ?",
        descriptionKey,
        requiresOnsite,
        isActive,
        id);
  }

  public UUID insertSkill(String key, String nameKey, UUID categoryId) {
    UUID id = UUID.randomUUID();
    jdbc.update(
        "INSERT INTO skills (id, key, name_key, category_id) VALUES (?, ?, ?, ?)",
        id,
        key,
        nameKey,
        categoryId);
    return id;
  }

  public int updateSkill(UUID id, String nameKey, UUID categoryId, Boolean isActive) {
    return jdbc.update(
        "UPDATE skills SET name_key = COALESCE(?, name_key),"
            + " category_id = COALESCE(?, category_id), is_active = COALESCE(?, is_active)"
            + " WHERE id = ?",
        nameKey,
        categoryId,
        isActive,
        id);
  }

  /**
   * Translation upsert.
   *
   * <p>Updating in place, not inserting a new row: the unique index is (key, language), and the
   * version trigger bumps on UPDATE so a client holding a cached value knows to refetch.
   */
  public void upsertTranslation(String key, String languageCode, String value) {
    jdbc.update(
        "INSERT INTO translations (key, language_code, value) VALUES (?, ?, ?)"
            + " ON CONFLICT (key, language_code) DO UPDATE SET value = EXCLUDED.value",
        key,
        languageCode,
        value);
  }

  public boolean languageExists(String languageCode) {
    Boolean exists =
        jdbc.queryForObject(
            "SELECT EXISTS (SELECT 1 FROM languages WHERE code = ? AND is_active)",
            Boolean.class,
            languageCode);
    return Boolean.TRUE.equals(exists);
  }

  // ------------------------------------------------------------------ mapping

  private <T> Optional<T> one(
      String sql, org.springframework.jdbc.core.RowMapper<T> mapper, Object arg) {
    return jdbc.query(sql, mapper, arg).stream().findFirst();
  }

  private static CategoryRow mapCategory(ResultSet rs, int rowNum) throws SQLException {
    return new CategoryRow(
        uuid(rs, "id"),
        uuid(rs, "parent_id"),
        rs.getString("key"),
        rs.getString("icon"),
        rs.getInt("sort_order"),
        rs.getBoolean("requires_verification"),
        rs.getBoolean("is_regulated"));
  }

  private static SubcategoryRow mapSubcategory(ResultSet rs, int rowNum) throws SQLException {
    return new SubcategoryRow(
        uuid(rs, "id"), uuid(rs, "category_id"), rs.getString("key"), rs.getInt("sort_order"));
  }

  private static ServiceRow mapService(ResultSet rs, int rowNum) throws SQLException {
    return new ServiceRow(
        uuid(rs, "id"),
        uuid(rs, "subcategory_id"),
        rs.getString("key"),
        rs.getString("description_key"),
        rs.getBoolean("requires_onsite"));
  }

  private static List<String> stringArray(ResultSet rs, String column) throws SQLException {
    java.sql.Array array = rs.getArray(column);
    return array == null ? List.of() : List.of((String[]) array.getArray());
  }

  private static UUID uuid(ResultSet rs, String column) throws SQLException {
    Object value = rs.getObject(column);
    if (value == null) {
      return null;
    }
    return value instanceof UUID id ? id : UUID.fromString(value.toString());
  }

  // -------------------------------------------------------------------- rows

  public record CountryRow(
      String code,
      String name,
      String dialCode,
      String currency,
      String timezone,
      List<String> languages,
      String paymentProvider,
      String emergencyNumbersJson) {}

  public record CategoryRow(
      UUID id,
      UUID parentId,
      String key,
      String icon,
      int sortOrder,
      boolean requiresVerification,
      boolean isRegulated) {}

  public record SubcategoryRow(UUID id, UUID categoryId, String key, int sortOrder) {}

  public record ServiceRow(
      UUID id, UUID subcategoryId, String key, String descriptionKey, boolean requiresOnsite) {}

  public record SkillRow(UUID id, String key, String nameKey, UUID categoryId) {}

  public record CityRow(UUID id, String name, String countryCode) {}

  public record TranslationRow(String languageCode, String value, String version) {}
}
