package com.popelry.platform.auth;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2TokenValidator;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.security.oauth2.jwt.JwtValidators;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.stereotype.Service;

/** Issues access tokens and the intermediate token that a pending MFA step-up carries. */
@Service
public class TokenService {

  private final JwtEncoder encoder;
  private final AuthProperties properties;
  private final NimbusJwtDecoder mfaDecoder;

  public TokenService(
      JwtEncoder encoder, AuthProperties properties, SigningKeyProvider signingKeys) {
    this.encoder = encoder;
    this.properties = properties;

    // Separate decoder, same key. The audience differs, and that difference is the
    // whole control: an MFA token must never verify against the access-token decoder.
    this.mfaDecoder =
        NimbusJwtDecoder.withPublicKey(signingKeys.publicKey())
            .signatureAlgorithm(SignatureAlgorithm.RS256)
            .build();
    OAuth2TokenValidator<Jwt> issuer =
        JwtValidators.createDefaultWithIssuer(properties.getIssuer());
    OAuth2TokenValidator<Jwt> audience =
        token ->
            token.getAudience() != null && token.getAudience().contains(properties.getMfaAudience())
                ? org.springframework.security.oauth2.core.OAuth2TokenValidatorResult.success()
                : org.springframework.security.oauth2.core.OAuth2TokenValidatorResult.failure(
                    new org.springframework.security.oauth2.core.OAuth2Error(
                        "invalid_token", "Not an MFA token", null));
    this.mfaDecoder.setJwtValidator(new DelegatingOAuth2TokenValidator<>(issuer, audience));
  }

  public IssuedToken mintAccessToken(
      UUID userId,
      String countryCode,
      List<String> roles,
      List<String> permissions,
      UUID sessionFamilyId) {
    Instant now = Instant.now();
    Instant expiresAt = now.plus(properties.getAccessTokenTtl());

    JwtClaimsSet.Builder claims =
        JwtClaimsSet.builder()
            .issuer(properties.getIssuer())
            .issuedAt(now)
            .expiresAt(expiresAt)
            .subject(userId.toString())
            .audience(List.of(properties.getAudience()))
            .claim("roles", roles)
            .claim("permissions", permissions)
            .claim("country", countryCode);
    if (sessionFamilyId != null) {
      // Lets a client correlate its access token with the session it can revoke.
      claims.claim("sid", sessionFamilyId.toString());
    }

    Jwt token =
        encoder.encode(
            JwtEncoderParameters.from(
                JwsHeader.with(SignatureAlgorithm.RS256).build(), claims.build()));
    return new IssuedToken(token.getTokenValue(), expiresAt, properties.getAccessTokenTtl());
  }

  /** Short-lived proof that a password was accepted, used only at {@code /v1/auth/mfa/verify}. */
  public IssuedToken mintMfaToken(UUID userId) {
    Instant now = Instant.now();
    Instant expiresAt = now.plus(properties.getMfaTokenTtl());
    JwtClaimsSet claims =
        JwtClaimsSet.builder()
            .issuer(properties.getIssuer())
            .issuedAt(now)
            .expiresAt(expiresAt)
            .subject(userId.toString())
            .audience(List.of(properties.getMfaAudience()))
            .claim("purpose", "MFA")
            .build();
    Jwt token =
        encoder.encode(
            JwtEncoderParameters.from(JwsHeader.with(SignatureAlgorithm.RS256).build(), claims));
    return new IssuedToken(token.getTokenValue(), expiresAt, properties.getMfaTokenTtl());
  }

  /**
   * Verifies an MFA token and returns the user id it names.
   *
   * @throws JwtException when the signature, issuer, audience or expiry is wrong
   */
  public UUID verifyMfaToken(String token) {
    Jwt jwt = mfaDecoder.decode(token);
    return UUID.fromString(jwt.getSubject());
  }

  /** An access token and the moment it stops being valid. */
  public record IssuedToken(String token, Instant expiresAt, Duration ttl) {
    public long expiresInSeconds() {
      return ttl.toSeconds();
    }
  }
}
