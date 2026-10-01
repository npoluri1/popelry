package com.popelry.platform.auth;

import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jose.jwk.KeyUse;
import com.nimbusds.jose.jwk.RSAKey;
import com.nimbusds.jose.jwk.source.ImmutableJWKSet;
import java.util.List;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.OAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2TokenValidatorResult;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtValidators;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.oauth2.jwt.NimbusJwtEncoder;

/**
 * Token signing and verification, built in-process.
 *
 * <p>We are the issuer and the verifier, so both halves come from the same {@link
 * SigningKeyProvider} instance and nothing is dialled. The block this replaces configured a
 * resource server against {@code http://localhost:8080/.well-known/jwks.json} — our own address —
 * which is why authentication had never worked. A verifier that fetches its keys over the network
 * from itself is not a configuration mistake with a narrow blast radius; it is an auth outage that
 * looks like an intermittent 401.
 */
@Configuration
public class JwtConfiguration {

  /** RS256: asymmetric, so a verifier never needs the ability to mint. */
  @Bean
  JwtEncoder jwtEncoder(SigningKeyProvider keys) {
    RSAKey jwk =
        new RSAKey.Builder(keys.publicKey())
            .privateKey(keys.privateKey())
            .keyID(keys.keyId())
            .keyUse(KeyUse.SIGNATURE)
            .algorithm(com.nimbusds.jose.JWSAlgorithm.RS256)
            .build();
    return new NimbusJwtEncoder(new ImmutableJWKSet<>(new JWKSet(jwk)));
  }

  /**
   * Verifies our own access tokens.
   *
   * <p>Three checks, and dropping any one of them is a real vulnerability: the signature proves we
   * minted it, the issuer claim places it, and the audience claim keeps a token minted for one
   * consumer from being accepted by another. The audience check matters here because the MFA
   * step-up token is signed with the same key but carries a different audience — without this, a
   * half-authenticated token would be a full session.
   */
  @Bean
  JwtDecoder jwtDecoder(SigningKeyProvider keys, AuthProperties properties) {
    NimbusJwtDecoder decoder =
        NimbusJwtDecoder.withPublicKey(keys.publicKey())
            .signatureAlgorithm(SignatureAlgorithm.RS256)
            .build();

    OAuth2TokenValidator<Jwt> issuer =
        JwtValidators.createDefaultWithIssuer(properties.getIssuer());

    OAuth2TokenValidator<Jwt> audience =
        token -> {
          List<String> values = token.getAudience();
          if (values != null && values.contains(properties.getAudience())) {
            return OAuth2TokenValidatorResult.success();
          }
          return OAuth2TokenValidatorResult.failure(
              new OAuth2Error(
                  "invalid_token",
                  "The token is not intended for this audience",
                  "https://tools.ietf.org/html/rfc6750#section-3.1"));
        };

    decoder.setJwtValidator(new DelegatingOAuth2TokenValidator<>(issuer, audience));
    return decoder;
  }

  /**
   * BCrypt, not a fast hash.
   *
   * <p>Passwords are the one credential an attacker can verify offline as fast as their hardware
   * allows, so the cost factor is the control. Strength 12 is ~250ms on current hardware: slow
   * enough to make a dump expensive to crack, fast enough that a login burst does not exhaust the
   * pool.
   */
  @Bean
  PasswordEncoder passwordEncoder(AuthProperties properties) {
    return new BCryptPasswordEncoder(properties.getPassword().getBcryptStrength());
  }
}
