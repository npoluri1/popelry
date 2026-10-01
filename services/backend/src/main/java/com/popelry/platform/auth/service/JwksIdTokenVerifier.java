package com.popelry.platform.auth.service;

import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import java.util.List;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.OAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2TokenValidatorResult;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.security.oauth2.jwt.JwtValidators;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;

/**
 * Verifies an id_token against the provider's JWK set.
 *
 * <p>Three checks, all required: the signature against the provider's published keys, the issuer,
 * and the audience. The audience check is the one that is most often skipped and most damaging — a
 * Google id_token is minted for a specific client id, and without checking {@code aud} any other
 * application's token would be accepted here as proof of identity.
 *
 * <p>The JWK set is fetched lazily and cached by {@link NimbusJwtDecoder}, so verification does not
 * call the provider on every login.
 */
public class JwksIdTokenVerifier implements SocialTokenVerifier {

  private final String provider;
  private final JwtDecoder decoder;
  private final List<String> audiences;

  public JwksIdTokenVerifier(
      String provider, String issuer, String jwkSetUri, List<String> audiences) {
    this.provider = provider;
    this.audiences = List.copyOf(audiences);

    NimbusJwtDecoder delegate = NimbusJwtDecoder.withJwkSetUri(jwkSetUri).build();
    OAuth2TokenValidator<Jwt> issuerAndTime = JwtValidators.createDefaultWithIssuer(issuer);
    OAuth2TokenValidator<Jwt> audience =
        token -> {
          java.util.List<String> tokenAudience = token.getAudience();
          if (tokenAudience != null && tokenAudience.stream().anyMatch(this.audiences::contains)) {
            return OAuth2TokenValidatorResult.success();
          }
          return OAuth2TokenValidatorResult.failure(
              new OAuth2Error("invalid_token", "The token audience is not a known client", null));
        };
    delegate.setJwtValidator(new DelegatingOAuth2TokenValidator<>(issuerAndTime, audience));
    this.decoder = delegate;
  }

  @Override
  public String provider() {
    return provider;
  }

  @Override
  public SocialPrincipal verify(String idToken) {
    if (audiences.isEmpty()) {
      // Refusing is the only safe behaviour. A verifier with no configured audience cannot tell our
      // token from anyone else's, and accepting it would be worse than the feature being off.
      throw new BusinessRuleException(
          ErrorCode.SERVICE_UNAVAILABLE,
          provider + " sign-in is not configured on this environment");
    }
    try {
      Jwt jwt = decoder.decode(idToken);
      String subject = jwt.getSubject();
      if (subject == null || subject.isBlank()) {
        throw new BusinessRuleException(
            ErrorCode.UNAUTHENTICATED, "The provider token has no subject");
      }
      return new SocialPrincipal(
          provider,
          subject,
          jwt.getClaimAsString("email"),
          readEmailVerified(jwt.getClaim("email_verified")));
    } catch (JwtException e) {
      throw new BusinessRuleException(
          ErrorCode.UNAUTHENTICATED, "The " + provider + " token could not be verified");
    }
  }

  /**
   * Google sends a boolean, Apple sends the string "true". Both are handled rather than assuming.
   */
  private static boolean readEmailVerified(Object claim) {
    if (claim instanceof Boolean value) {
      return value;
    }
    return "true".equalsIgnoreCase(String.valueOf(claim));
  }
}
