package com.popelry.platform.auth;

import java.util.ArrayList;
import java.util.List;
import org.springframework.core.convert.converter.Converter;
import org.springframework.security.authentication.AbstractAuthenticationToken;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;

/**
 * Turns the token's claims into Spring Security authorities.
 *
 * <p>Two claim types, deliberately separate. {@code roles} becomes {@code ROLE_<code>} so that
 * {@code @PreAuthorize("hasRole('ADMIN')")} reads naturally, and {@code permissions} become bare
 * authorities so a fine-grained check is {@code hasAuthority('payment:refund')}. Roles answer "who
 * are you"; permissions answer "what may you do", and conflating them is how a role rename silently
 * grants a capability.
 *
 * <p>The claims come from the database at token-mint time, not from the request, so a client cannot
 * widen its own authorities by asking nicely.
 */
public class RoleAwareJwtAuthenticationConverter
    implements Converter<Jwt, AbstractAuthenticationToken> {

  @Override
  public AbstractAuthenticationToken convert(Jwt jwt) {
    List<GrantedAuthority> authorities = new ArrayList<>();

    for (String role : claim(jwt, "roles")) {
      authorities.add(new SimpleGrantedAuthority("ROLE_" + role));
    }
    // Permissions are already namespaced (resource:action), so they are not prefixed. A permission
    // authority must not collide with a role authority.
    for (String permission : claim(jwt, "permissions")) {
      authorities.add(new SimpleGrantedAuthority(permission));
    }

    return new JwtAuthenticationToken(jwt, authorities, jwt.getSubject());
  }

  private static List<String> claim(Jwt jwt, String name) {
    List<String> values = jwt.getClaimAsStringList(name);
    return values == null ? List.of() : values;
  }
}
