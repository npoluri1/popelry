package com.popelry.platform.auth.service;

import com.popelry.platform.auth.repository.UserRepository;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** The signed-in user's own profile. */
@Service
public class ProfileService {

  private final UserRepository users;

  public ProfileService(UserRepository users) {
    this.users = users;
  }

  public ProfileView get(UUID userId) {
    UserRepository.Account account = require(userId);
    UserRepository.Profile profile = users.profile(userId).orElse(null);
    return new ProfileView(
        account.id(),
        account.countryCode(),
        account.email(),
        account.phone(),
        account.status(),
        account.mfaEnabled(),
        users.roleCodes(userId),
        profile == null ? null : profile.displayName(),
        profile == null ? null : profile.preferredLanguage(),
        profile == null ? null : profile.preferredCityId(),
        profile == null ? null : profile.timezone(),
        profile == null ? null : profile.notificationPrefsJson());
  }

  @Transactional
  public ProfileView update(
      UUID userId,
      String displayName,
      String language,
      UUID cityId,
      String timezone,
      String notificationPrefsJson) {
    UserRepository.Account account = require(userId);

    if (language != null) {
      UserRepository.CountryConfig country =
          users.countryConfig(account.countryCode()).orElse(null);
      if (country != null && !country.languages().contains(language)) {
        throw new BusinessRuleException(
            ErrorCode.VALIDATION_ERROR,
            "This language is not offered in this country",
            java.util.Map.of("supported", country.languages()));
      }
    }
    if (cityId != null && !users.cityBelongsToCountry(cityId, account.countryCode())) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR, "The selected city is not in this country");
    }

    users.updateProfile(userId, displayName, language, cityId, timezone, notificationPrefsJson);
    return get(userId);
  }

  private UserRepository.Account require(UUID userId) {
    return users
        .findById(userId)
        .orElseThrow(() -> new BusinessRuleException(ErrorCode.NOT_FOUND, "No such account"));
  }

  public record ProfileView(
      UUID userId,
      String countryCode,
      String email,
      String phone,
      String status,
      boolean mfaEnabled,
      List<String> roles,
      String displayName,
      String preferredLanguage,
      UUID preferredCityId,
      String timezone,
      String notificationPrefsJson) {}
}
