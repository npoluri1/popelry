package com.popelry.platform.auth.api;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.popelry.platform.auth.AuthenticatedPrincipal;
import com.popelry.platform.auth.repository.UserRepository;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import com.popelry.platform.common.web.ApiResponse;
import java.util.List;
import java.util.UUID;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Administrative reads, and the reference example of role-scoped access.
 *
 * <p>Two gates, and they are different kinds of control:
 *
 * <ol>
 *   <li>{@code @PreAuthorize} answers "may this role read users at all" from the token's
 *       authorities.
 *   <li>the country check answers "may this caller read <em>this</em> user" from the token's
 *       country claim against the target row.
 * </ol>
 *
 * <p>The second gate is why a {@code COUNTRY_ADMIN} is not simply a weaker {@code ADMIN}. Role
 * alone is not enough: without the row-level check, a country administrator in one market could
 * read customers in another. That is the {@code RESOURCE_NOT_IN_SCOPE} code in API_SPEC §2, and it
 * returns 403 rather than 404 deliberately — the caller is entitled to know the resource exists and
 * is out of their scope.
 */
@RestController
@RequestMapping("/v1/admin/users")
public class AdminUserController {

  private final UserRepository users;

  public AdminUserController(UserRepository users) {
    this.users = users;
  }

  @GetMapping("/{userId}")
  @PreAuthorize("hasAnyAuthority('user:read')")
  public ApiResponse<UserSummary> getUser(
      @AuthenticationPrincipal Jwt jwt, @PathVariable UUID userId) {
    AuthenticatedPrincipal caller = AuthenticatedPrincipal.from(jwt);

    UserRepository.Account target =
        users
            .findById(userId)
            .orElseThrow(() -> new BusinessRuleException(ErrorCode.NOT_FOUND, "No such user"));

    boolean isSuperAdmin = caller.roles().contains("SUPER_ADMIN");
    if (!isSuperAdmin && !target.countryCode().equals(caller.countryCode())) {
      throw new BusinessRuleException(
          ErrorCode.RESOURCE_NOT_IN_SCOPE, "That user is outside your country scope");
    }

    return ApiResponse.ok(
        new UserSummary(
            target.id(),
            target.countryCode(),
            target.email(),
            target.phone(),
            target.status(),
            target.mfaEnabled(),
            users.roleCodes(target.id())));
  }

  public record UserSummary(
      @JsonProperty("user_id") UUID userId,
      @JsonProperty("country_code") String countryCode,
      @JsonProperty("email") String email,
      @JsonProperty("phone") String phone,
      @JsonProperty("status") String status,
      @JsonProperty("mfa_enabled") boolean mfaEnabled,
      @JsonProperty("roles") List<String> roles) {}
}
