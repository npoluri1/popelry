package com.popelry.platform.auth.service;

import com.popelry.platform.auth.AuthProperties;
import com.popelry.platform.auth.repository.UserRepository;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Account creation.
 *
 * <p>The required set stays minimal on purpose (FSD §6.5): country, language, city, and a
 * credential. Every extra <em>required</em> field is a measurable drop in completion. The optional
 * bio and interest tags ride along at signup because the profile screens are not built yet — they
 * are stored permanently now, so the value the user typed is not thrown away, but nothing here
 * makes them mandatory.
 */
@Service
public class RegistrationService {

  private static final String DEFAULT_CUSTOMER_ROLE = "CUSTOMER";

  private final UserRepository users;
  private final PasswordEncoder passwordEncoder;
  private final SessionIssuer issuer;
  private final AuthProperties properties;

  public RegistrationService(
      UserRepository users,
      PasswordEncoder passwordEncoder,
      SessionIssuer issuer,
      AuthProperties properties) {
    this.users = users;
    this.passwordEncoder = passwordEncoder;
    this.issuer = issuer;
    this.properties = properties;
  }

  @Transactional
  public SessionIssuer.IssuedSession register(
      RegistrationCommand command, String userAgent, String ipAddress) {
    UserRepository.CountryConfig country =
        users
            .countryConfig(command.countryCode())
            .filter(UserRepository.CountryConfig::active)
            .orElseThrow(
                () ->
                    new BusinessRuleException(
                        ErrorCode.UNSUPPORTED_COUNTRY,
                        "This country is not enabled yet",
                        Map.of("country_code", command.countryCode())));

    if (command.email() == null && command.phone() == null) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR, "An email address or a phone number is required");
    }

    String language = command.preferredLanguage() == null ? "en" : command.preferredLanguage();
    if (!country.languages().contains(language)) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "This language is not offered in this country",
          Map.of("language", language, "supported", country.languages()));
    }

    if (command.preferredCityId() != null
        && !users.cityBelongsToCountry(command.preferredCityId(), command.countryCode())) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR, "The selected city is not in this country");
    }

    List<String> interests = sanitizeInterests(command.interests());
    if (command.bio() != null && command.bio().length() > MAX_BIO_LENGTH) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "Bio must be at most " + MAX_BIO_LENGTH + " characters");
    }

    if (command.email() != null && users.emailTaken(command.countryCode(), command.email())) {
      throw new BusinessRuleException(
          ErrorCode.DUPLICATE_REQUEST, "That email address is already registered");
    }
    if (command.phone() != null && users.phoneTaken(command.countryCode(), command.phone())) {
      throw new BusinessRuleException(
          ErrorCode.DUPLICATE_REQUEST, "That phone number is already registered");
    }

    String passwordHash = hashPassword(command.password());

    UUID userId =
        users.create(
            command.countryCode(),
            command.email(),
            command.phone(),
            passwordHash,
            language,
            command.preferredCityId(),
            command.bio(),
            interests);

    users.assignRole(userId, DEFAULT_CUSTOMER_ROLE, command.countryCode());

    // Create inserts PENDING; without this the account can never pass the active check on a later
    // login, because no verification endpoint exists to move it to ACTIVE. See
    // activateOnRegistration.
    users.activateOnRegistration(userId);

    UserRepository.Account account =
        users
            .findById(userId)
            .orElseThrow(() -> new IllegalStateException("The account just created is missing"));

    return issuer.open(account, userAgent, ipAddress);
  }

  /**
   * Hashes the password, or returns null for an OTP-only account.
   *
   * <p>A missing password is allowed — OTP-first is the norm in India — but a present one must
   * clear the policy floor. Returning null rather than an empty hash matters: an empty hash is a
   * value that could accidentally match.
   */
  private String hashPassword(String password) {
    if (password == null || password.isEmpty()) {
      return null;
    }
    AuthProperties.Password policy = properties.getPassword();
    if (password.length() < policy.getMinLength()) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "Password must be at least " + policy.getMinLength() + " characters");
    }
    if (password.length() > policy.getMaxLength()) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "Password must be at most " + policy.getMaxLength() + " characters");
    }
    return passwordEncoder.encode(password);
  }

  /** Bio is display text, not identity: long enough to say something, short enough to render. */
  static final int MAX_BIO_LENGTH = 500;

  private static final int MAX_INTEREST_TAGS = 20;
  private static final int MAX_INTEREST_TAG_LENGTH = 40;

  /**
   * Trims, de-duplicates and caps the interest tags.
   *
   * <p>A free-text array from the client is exactly the shape that quietly becomes an abuse vector
   * — a thousand tags of forty kilobytes each is a stored denial-of-service — so the cap is applied
   * here rather than trusted to the UI. Deduplication is case-insensitive: "Cycling" and
   * "cycling" are one interest to the person who typed them, and a tag list carrying both is
   * noise. The first-seen casing wins; order is preserved because the client sends the tags in
   * display order.
   */
  private static List<String> sanitizeInterests(List<String> raw) {
    if (raw == null || raw.isEmpty()) {
      return List.of();
    }
    Set<String> cleaned = new LinkedHashSet<>();
    Set<String> seen = new java.util.HashSet<>();
    for (String tag : raw) {
      if (tag == null) {
        continue;
      }
      String trimmed = tag.trim();
      if (trimmed.isEmpty() || trimmed.length() > MAX_INTEREST_TAG_LENGTH) {
        continue;
      }
      if (!seen.add(trimmed.toLowerCase(java.util.Locale.ROOT))) {
        continue;
      }
      cleaned.add(trimmed);
      if (cleaned.size() >= MAX_INTEREST_TAGS) {
        break;
      }
    }
    return List.copyOf(cleaned);
  }

  public record RegistrationCommand(
      String countryCode,
      String email,
      String phone,
      String password,
      String preferredLanguage,
      UUID preferredCityId,
      String bio,
      List<String> interests) {}
}
