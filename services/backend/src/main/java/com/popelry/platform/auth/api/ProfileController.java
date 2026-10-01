package com.popelry.platform.auth.api;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.popelry.platform.auth.AuthenticatedPrincipal;
import com.popelry.platform.auth.service.ProfileService;
import com.popelry.platform.common.web.ApiResponse;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * The caller's own profile.
 *
 * <p>There is no {@code /v1/profile/{userId}}. The user id comes from the token, never from the
 * path, which removes the entire class of "changed the id in the URL" bugs rather than guarding
 * against it. Reading another user's profile is a support and admin concern, and lives behind those
 * roles.
 */
@RestController
@RequestMapping("/v1/profile")
public class ProfileController {

  private final ProfileService profiles;

  public ProfileController(ProfileService profiles) {
    this.profiles = profiles;
  }

  @GetMapping
  public ApiResponse<ProfileService.ProfileView> get(@AuthenticationPrincipal Jwt jwt) {
    return ApiResponse.ok(profiles.get(AuthenticatedPrincipal.from(jwt).userId()));
  }

  @PatchMapping
  public ApiResponse<ProfileService.ProfileView> patch(
      @AuthenticationPrincipal Jwt jwt, @RequestBody UpdateProfileRequest request) {
    return ApiResponse.ok(
        profiles.update(
            AuthenticatedPrincipal.from(jwt).userId(),
            request.displayName(),
            request.preferredLanguage(),
            request.preferredCityId(),
            request.timezone(),
            request.notificationPrefsJson()));
  }

  public record UpdateProfileRequest(
      @JsonProperty("display_name") String displayName,
      @JsonProperty("preferred_language") String preferredLanguage,
      @JsonProperty("preferred_city_id") UUID preferredCityId,
      @JsonProperty("timezone") String timezone,
      @JsonProperty("notification_prefs") String notificationPrefsJson) {}
}
