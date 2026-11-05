package com.popelry.platform.business.service;

import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Business signup funnel storage (Stage 10, F5).
 *
 * <p>One application per user, upserted as the applicant fills the form — the same resume semantics
 * expert onboarding has, in one step instead of four. The applicant is never a parameter: every
 * call reads the subject from the verified token, so a crafted request cannot write into somebody
 * else's application.
 */
@Service
public class BusinessOnboardingService {

  private final JdbcTemplate jdbc;

  public BusinessOnboardingService(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  /** The caller's current application, or {@code null} when they have not started. */
  @Transactional(readOnly = true)
  public ApplicationView current(UUID userId) {
    return jdbc.query(
        "SELECT id, company_name, contact_name, email, phone, category_key, team_size,"
            + " status, created_at"
            + " FROM business_applications WHERE user_id = ?",
        rs ->
            rs.next()
                ? new ApplicationView(
                    UUID.fromString(rs.getString("id")),
                    rs.getString("company_name"),
                    rs.getString("contact_name"),
                    rs.getString("email"),
                    rs.getString("phone"),
                    rs.getString("category_key"),
                    rs.getString("team_size"),
                    rs.getString("status"),
                    rs.getTimestamp("created_at").toInstant())
                : null,
        userId);
  }

  /** Creates or updates the caller's application and returns it as stored. */
  @Transactional
  public ApplicationView save(UUID userId, String countryCode, ApplicationInput input) {
    String companyName = require(input.companyName(), "company_name", 120);
    String contactName = require(input.contactName(), "contact_name", 120);
    String email = require(input.email(), "email", 255);
    if (!email.contains("@")
        || email.indexOf('@') == 0
        || email.indexOf('@') == email.length() - 1) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "email must look like an email address",
          Map.of("field", "email", "reason", "not a valid address"));
    }

    ApplicationView stored =
        jdbc.query(
            "INSERT INTO business_applications"
                + " (user_id, company_name, contact_name, email, phone, country_code,"
                + " category_key, team_size, message)"
                + " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
                + " ON CONFLICT (user_id) DO UPDATE SET"
                + " company_name = EXCLUDED.company_name,"
                + " contact_name = EXCLUDED.contact_name,"
                + " email = EXCLUDED.email,"
                + " phone = EXCLUDED.phone,"
                + " category_key = EXCLUDED.category_key,"
                + " team_size = EXCLUDED.team_size,"
                + " message = EXCLUDED.message,"
                + " updated_at = now()"
                + " RETURNING id, company_name, contact_name, email, phone, category_key,"
                + " team_size, status, created_at",
            rs -> {
              rs.next();
              return new ApplicationView(
                  UUID.fromString(rs.getString("id")),
                  rs.getString("company_name"),
                  rs.getString("contact_name"),
                  rs.getString("email"),
                  rs.getString("phone"),
                  rs.getString("category_key"),
                  rs.getString("team_size"),
                  rs.getString("status"),
                  rs.getTimestamp("created_at").toInstant());
            },
            userId,
            companyName,
            contactName,
            email,
            trimTo(input.phone(), 40),
            countryCode == null || countryCode.length() != 2 ? "IN" : countryCode.toUpperCase(),
            trimTo(input.categoryKey(), 60),
            trimTo(input.teamSize(), 30),
            trimTo(input.message(), 2000));
    return stored;
  }

  private static String require(String value, String field, int max) {
    String trimmed = value == null ? "" : value.trim();
    if (trimmed.isEmpty() || trimmed.length() > max) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          field + " is required (1-" + max + " characters)",
          Map.of("field", field, "reason", trimmed.isEmpty() ? "required" : "too long"));
    }
    return trimmed;
  }

  private static String trimTo(String value, int max) {
    if (value == null) {
      return null;
    }
    String trimmed = value.trim();
    return trimmed.isEmpty() ? null : trimmed.substring(0, Math.min(trimmed.length(), max));
  }

  public record ApplicationInput(
      String companyName,
      String contactName,
      String email,
      String phone,
      String categoryKey,
      String teamSize,
      String message) {}

  public record ApplicationView(
      @com.fasterxml.jackson.annotation.JsonProperty("id") UUID id,
      @com.fasterxml.jackson.annotation.JsonProperty("company_name") String companyName,
      @com.fasterxml.jackson.annotation.JsonProperty("contact_name") String contactName,
      @com.fasterxml.jackson.annotation.JsonProperty("email") String email,
      @com.fasterxml.jackson.annotation.JsonProperty("phone") String phone,
      @com.fasterxml.jackson.annotation.JsonProperty("category_key") String categoryKey,
      @com.fasterxml.jackson.annotation.JsonProperty("team_size") String teamSize,
      @com.fasterxml.jackson.annotation.JsonProperty("status") String status,
      @com.fasterxml.jackson.annotation.JsonProperty("created_at") Instant createdAt) {}
}
