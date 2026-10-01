package com.popelry.platform.auth;

import java.util.List;
import java.util.UUID;
import org.springframework.security.oauth2.jwt.Jwt;

/** The claims an endpoint needs, read from an already-verified token. */
public record AuthenticatedPrincipal(
    UUID userId, String countryCode, List<String> roles, UUID sessionFamilyId) {

  public static AuthenticatedPrincipal from(Jwt jwt) {
    List<String> roles = jwt.getClaimAsStringList("roles");
    String sessionId = jwt.getClaimAsString("sid");
    return new AuthenticatedPrincipal(
        UUID.fromString(jwt.getSubject()),
        jwt.getClaimAsString("country"),
        roles == null ? List.of() : roles,
        sessionId == null ? null : UUID.fromString(sessionId));
  }
}
