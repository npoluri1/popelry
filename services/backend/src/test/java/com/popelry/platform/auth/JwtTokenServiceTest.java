package com.popelry.platform.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtException;

/**
 * The token boundary.
 *
 * <p>These tests exist because the class of bug they cover is invisible without them: if the MFA
 * token verified against the access-token decoder, a half-authenticated session would be a full one
 * and nothing would look wrong. The audience claim is the entire control, so it is asserted both
 * ways.
 */
class JwtTokenServiceTest {

  private final AuthProperties properties = testProperties();
  private final SigningKeyProvider signingKeys = new SigningKeyProvider(properties);
  private final JwtConfiguration configuration = new JwtConfiguration();
  private final JwtEncoder encoder = configuration.jwtEncoder(signingKeys);
  private final JwtDecoder decoder = configuration.jwtDecoder(signingKeys, properties);
  private final TokenService tokens = new TokenService(encoder, properties, signingKeys);

  @Test
  @DisplayName("an access token carries the role, permission, country and session claims")
  void accessTokenCarriesClaims() {
    UUID userId = UUID.randomUUID();
    UUID familyId = UUID.randomUUID();

    TokenService.IssuedToken issued =
        tokens.mintAccessToken(
            userId, "IN", List.of("CUSTOMER"), List.of("profile:read"), familyId);

    Jwt jwt = decoder.decode(issued.token());
    assertThat(jwt.getSubject()).isEqualTo(userId.toString());
    assertThat(jwt.getClaimAsStringList("roles")).containsExactly("CUSTOMER");
    assertThat(jwt.getClaimAsStringList("permissions")).containsExactly("profile:read");
    assertThat(jwt.getClaimAsString("country")).isEqualTo("IN");
    assertThat(jwt.getClaimAsString("sid")).isEqualTo(familyId.toString());
    assertThat(jwt.getAudience()).containsExactly(properties.getAudience());
  }

  @Test
  @DisplayName("an access token cannot be presented as an MFA token")
  void accessTokenIsNotAnMfaToken() {
    TokenService.IssuedToken access =
        tokens.mintAccessToken(UUID.randomUUID(), "IN", List.of("CUSTOMER"), List.of(), null);

    assertThatThrownBy(() -> tokens.verifyMfaToken(access.token()))
        .isInstanceOf(JwtException.class);
  }

  @Test
  @DisplayName("an MFA token cannot be presented as a session token")
  void mfaTokenIsNotAnAccessToken() {
    UUID userId = UUID.randomUUID();

    TokenService.IssuedToken mfa = tokens.mintMfaToken(userId);

    assertThatThrownBy(() -> decoder.decode(mfa.token())).isInstanceOf(JwtException.class);
    assertThat(tokens.verifyMfaToken(mfa.token())).isEqualTo(userId);
  }

  @Test
  @DisplayName("a token signed by another key is rejected")
  void foreignSignatureIsRejected() {
    AuthProperties otherProperties = testProperties();
    SigningKeyProvider otherKeys = new SigningKeyProvider(otherProperties);
    TokenService otherIssuer =
        new TokenService(configuration.jwtEncoder(otherKeys), otherProperties, otherKeys);

    TokenService.IssuedToken foreign =
        otherIssuer.mintAccessToken(UUID.randomUUID(), "IN", List.of("CUSTOMER"), List.of(), null);

    assertThatThrownBy(() -> decoder.decode(foreign.token())).isInstanceOf(JwtException.class);
  }

  private static AuthProperties testProperties() {
    AuthProperties properties = new AuthProperties();
    properties.setIssuer("https://test.popelry.local");
    properties.setAudience("popelry-api");
    properties.setMfaAudience("popelry-mfa");
    properties.setAccessTokenTtl(Duration.ofMinutes(15));
    properties.setRefreshTokenTtl(Duration.ofDays(30));
    properties.setMfaTokenTtl(Duration.ofMinutes(5));
    return properties;
  }
}
