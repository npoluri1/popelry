package com.popelry.platform.auth;

import com.popelry.platform.auth.service.JwksIdTokenVerifier;
import com.popelry.platform.auth.service.SocialTokenVerifier;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Social identity providers.
 *
 * <p>Both are registered unconditionally, and refuse at verification time when their audience list
 * is empty. Registering them only when configured would mean the API answered "unknown provider" in
 * an environment where the client still shows the button — a configuration gap that reads as a
 * product bug.
 */
@Configuration
public class SocialConfiguration {

  private static final String GOOGLE_ISSUER = "https://accounts.google.com";
  private static final String GOOGLE_JWKS = "https://www.googleapis.com/oauth2/v3/certs";
  private static final String APPLE_ISSUER = "https://appleid.apple.com";
  private static final String APPLE_JWKS = "https://appleid.apple.com/auth/keys";

  @Bean
  SocialTokenVerifier googleTokenVerifier(AuthProperties properties) {
    return new JwksIdTokenVerifier(
        "GOOGLE", GOOGLE_ISSUER, GOOGLE_JWKS, properties.getSocial().getGoogleAudiences());
  }

  @Bean
  SocialTokenVerifier appleTokenVerifier(AuthProperties properties) {
    return new JwksIdTokenVerifier(
        "APPLE", APPLE_ISSUER, APPLE_JWKS, properties.getSocial().getAppleAudiences());
  }
}
