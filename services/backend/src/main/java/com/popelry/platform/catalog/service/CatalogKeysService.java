package com.popelry.platform.catalog.service;

import java.sql.ResultSet;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.stereotype.Service;

/**
 * Reads the live catalog for the AI platform.
 *
 * <p>Deliberately {@code JdbcTemplate} rather than JPA entities. This is a read-only projection of
 * four key columns plus two boolean flags, assembled into one response, and never written here.
 * Four entity classes and a repository interface per table would add a persistence model to mirror
 * tables that already exist, and would let a future edit mutate catalog rows through an entity that
 * has no business doing that.
 *
 * <p>Every query filters on {@code is_active}. A deactivated category is a category we have
 * withdrawn, and the AI platform must not be able to route a customer to it — an inactive key in
 * the prompt is a key the model will use.
 */
@Service
public class CatalogKeysService {

  private final JdbcTemplate jdbc;

  public CatalogKeysService(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  /**
   * Assembles the current catalog.
   *
   * @param countryCode ISO country code to scope to, or empty for the union across all countries.
   *     Country is optional because the model needs a coherent key space to pick from and a
   *     category present only in one country should not silently vanish from the vocabulary;
   *     downstream matching still applies the customer's own country. Scoping becomes mandatory
   *     when a country genuinely needs a disjoint category set.
   */
  public CatalogKeysView load(Optional<String> countryCode) {
    return countryCode
        .filter(code -> !code.isBlank())
        .map(this::loadForCountry)
        .orElseGet(this::loadAll);
  }

  private CatalogKeysView loadAll() {
    return new CatalogKeysView(
        jdbc.queryForList("SELECT key FROM categories WHERE is_active ORDER BY key", String.class),
        jdbc.queryForList(
            "SELECT key FROM subcategories WHERE is_active ORDER BY key", String.class),
        jdbc.queryForList("SELECT key FROM skills WHERE is_active ORDER BY key", String.class),
        jdbc.queryForList(
            "SELECT key FROM categories WHERE is_active AND is_regulated ORDER BY key",
            String.class),
        verificationFlags("SELECT key, requires_verification FROM categories WHERE is_active"));
  }

  /**
   * Country scoping goes through {@code country_config}, which is the table that decides which
   * categories are offered where. A subcategory belongs to a category, so it is scoped by its
   * parent, and a skill by its category.
   */
  private CatalogKeysView loadForCountry(String countryCode) {
    return new CatalogKeysView(
        jdbc.queryForList(
            """
            SELECT c.key FROM categories c
            JOIN country_config cc ON cc.category_id = c.id
            WHERE cc.country_code = ? AND c.is_active
            ORDER BY c.key
            """,
            String.class,
            countryCode.toUpperCase()),
        jdbc.queryForList(
            """
            SELECT s.key FROM subcategories s
            JOIN categories c ON c.id = s.category_id
            JOIN country_config cc ON cc.category_id = c.id
            WHERE cc.country_code = ? AND s.is_active AND c.is_active
            ORDER BY s.key
            """,
            String.class,
            countryCode.toUpperCase()),
        jdbc.queryForList(
            """
            SELECT sk.key FROM skills sk
            JOIN categories c ON c.id = sk.category_id
            JOIN country_config cc ON cc.category_id = c.id
            WHERE cc.country_code = ? AND sk.is_active AND c.is_active
            ORDER BY sk.key
            """,
            String.class,
            countryCode.toUpperCase()),
        jdbc.queryForList(
            """
            SELECT c.key FROM categories c
            JOIN country_config cc ON cc.category_id = c.id
            WHERE cc.country_code = ? AND c.is_active AND c.is_regulated
            ORDER BY c.key
            """,
            String.class,
            countryCode.toUpperCase()),
        verificationFlags(
            """
            SELECT c.key, c.requires_verification FROM categories c
            JOIN country_config cc ON cc.category_id = c.id
            WHERE cc.country_code = ? AND c.is_active
            """,
            countryCode.toUpperCase()));
  }

  private Map<String, Boolean> verificationFlags(String sql, Object... args) {
    Map<String, Boolean> flags = new LinkedHashMap<>();
    // The lambda is ambiguous between JdbcTemplate's ResultSetExtractor and
    // RowCallbackHandler overloads, so it is typed explicitly. A void-bodied
    // RowCallbackHandler is the one that matches a side effect on a map.
    RowCallbackHandler handler =
        (ResultSet rs) -> flags.put(rs.getString("key"), rs.getBoolean("requires_verification"));
    jdbc.query(sql, handler, args);
    return flags;
  }
}
