package com.popelry.platform.payment.service;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

/**
 * JDBC implementation of {@link PricingRuleRepository}.
 *
 * <p>Resolution order is fixed and matches the unique indexes in the schema: expert, then
 * subcategory, then category, then country default. Each lookup filters {@code active = TRUE}, so
 * withdrawing a rule takes effect immediately rather than at the next deploy.
 *
 * <p>Every query is bounded by an equality predicate on a column that carries a unique index
 * ({@code pricing_rules_expert_uk}, {@code pricing_rules_subcategory_uk}, {@code
 * pricing_rules_category_uk}, {@code pricing_rules_country_default_uk}). None of them can return
 * more than one row, so a single-row query is correct rather than optimistic — if one ever could
 * return two, the database's own partial unique index would reject the second insert first.
 */
@Repository
public class JdbcPricingRuleRepository implements PricingRuleRepository {

  private static final String COLUMNS =
      """
      id, country_code, currency, category_key, subcategory_key, expert_id,
      price_per_minute_minor, fixed_price_minor, tax_rate_bps, platform_fee_bps, active
      """;

  private static final RowMapper<PricingRule> MAPPER = JdbcPricingRuleRepository::mapRow;

  private final JdbcTemplate jdbc;

  public JdbcPricingRuleRepository(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  @Override
  public Optional<PricingRule> findExpertRule(UUID expertId, String categoryKey) {
    if (expertId == null) {
      return Optional.empty();
    }
    return one(
        """
        SELECT %s FROM pricing_rules
        WHERE expert_id = ? AND category_key IS NOT DISTINCT FROM ? AND active
        """
            .formatted(COLUMNS),
        expertId,
        categoryKey);
  }

  @Override
  public Optional<PricingRule> findSubcategoryRule(String subcategoryKey, String countryCode) {
    if (subcategoryKey == null || countryCode == null) {
      return Optional.empty();
    }
    return one(
        """
        SELECT %s FROM pricing_rules
        WHERE subcategory_key = ? AND country_code = ? AND active
        """
            .formatted(COLUMNS),
        subcategoryKey,
        normaliseCountry(countryCode));
  }

  @Override
  public Optional<PricingRule> findCategoryRule(String categoryKey, String countryCode) {
    if (categoryKey == null || countryCode == null) {
      return Optional.empty();
    }
    return one(
        """
        SELECT %s FROM pricing_rules
        WHERE category_key = ? AND subcategory_key IS NULL AND country_code = ? AND active
        """
            .formatted(COLUMNS),
        categoryKey,
        normaliseCountry(countryCode));
  }

  @Override
  public Optional<PricingRule> findCountryDefault(String countryCode) {
    if (countryCode == null) {
      return Optional.empty();
    }
    return one(
        """
        SELECT %s FROM pricing_rules
        WHERE category_key IS NULL AND subcategory_key IS NULL AND expert_id IS NULL
          AND country_code = ? AND active
        """
            .formatted(COLUMNS),
        normaliseCountry(countryCode));
  }

  /**
   * The column is {@code CHAR(2)}, which pads with spaces and returns them. A rule stored under
   * {@code 'IN'} comes back as {@code 'IN'} but a comparison against {@code 'IN '}-padded input
   * would not match, and the failure mode is a silent fall-through to the country default — a
   * customer quietly charged the default rate.
   */
  private static String normaliseCountry(String countryCode) {
    return countryCode.trim().toUpperCase();
  }

  private Optional<PricingRule> one(String sql, Object... args) {
    List<PricingRule> rows = jdbc.query(sql, MAPPER, args);
    // A single-row query that somehow returned two is a data problem, not a "take the first"
    // decision. Silently picking one would bill someone at an arbitrary rate.
    if (rows.size() > 1) {
      throw new IllegalStateException(
          "pricing rule lookup expected at most 1 row but found "
              + rows.size()
              + "; the schema's"
              + " partial unique index should have prevented this");
    }
    return rows.stream().findFirst();
  }

  private static PricingRule mapRow(ResultSet rs, int rowNum) throws SQLException {
    return new PricingRule(
        rs.getObject("id", UUID.class),
        rs.getString("country_code").trim(),
        rs.getString("currency").trim(),
        rs.getString("category_key"),
        rs.getString("subcategory_key"),
        rs.getObject("expert_id", UUID.class),
        nullableLong(rs, "price_per_minute_minor"),
        nullableLong(rs, "fixed_price_minor"),
        rs.getInt("tax_rate_bps"),
        rs.getInt("platform_fee_bps"),
        rs.getBoolean("active"));
  }

  /**
   * {@code getLong} returns 0 for SQL NULL, which would turn "this rule has no per-minute price"
   * into "this rule charges nothing per minute". {@link PricingRule#requirePricePerMinuteMinor()}
   * exists to catch exactly that, and it cannot catch it if the null is already gone.
   */
  private static Long nullableLong(ResultSet rs, String column) throws SQLException {
    long value = rs.getLong(column);
    return rs.wasNull() ? null : value;
  }
}
