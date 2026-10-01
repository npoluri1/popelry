package com.popelry.platform.auth.service;

import com.popelry.platform.auth.AuthProperties;
import com.popelry.platform.auth.repository.UserRepository;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import java.util.Map;
import java.util.UUID;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Account creation.
 *
 * <p>Onboarding stays minimal on purpose (FSD §6.5): country, language, city, and a credential.
 * Every extra required field is a measurable drop in completion, and everything else can be asked
 * for later.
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
            command.preferredCityId());

    users.assignRole(userId, DEFAULT_CUSTOMER_ROLE, command.countryCode());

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

  public record RegistrationCommand(
      String countryCode,
      String email,
      String phone,
      String password,
      String preferredLanguage,
      UUID preferredCityId) {}
}
