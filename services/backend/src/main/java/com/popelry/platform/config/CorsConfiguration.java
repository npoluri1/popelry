package com.popelry.platform.config;

import java.util.List;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

/**
 * CORS, built from {@link CorsProperties}.
 *
 * <p>There was no CORS configuration at all before this, which is why the mobile web builds could
 * load but not talk to the API: the browser sent a preflight, the backend answered without the
 * {@code Access-Control-Allow-Origin} header, and the request was blocked before it was ever sent.
 * The web app hid the gap because it proxies server-side — its browser never calls the backend
 * directly.
 *
 * <p>The bean is always registered so {@code http.cors()} in {@link SecurityConfig} has something
 * to use; when no origins are configured it maps nothing, which is exactly "CORS off".
 */
@Configuration
public class CorsConfiguration {

  /**
   * Methods and headers are a fixed set rather than a wildcard.
   *
   * <p>{@code Authorization} is present because the mobile clients send a bearer token; {@code
   * Idempotency-Key} because the booking and payment calls require one. A wildcard here would also
   * have to be paired with {@code allowCredentials}, which is the combination browsers reject and
   * reviewers flag.
   */
  @Bean
  CorsConfigurationSource corsConfigurationSource(CorsProperties properties) {
    UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
    if (properties.getAllowedOrigins().isEmpty()) {
      return source;
    }

    org.springframework.web.cors.CorsConfiguration config =
        new org.springframework.web.cors.CorsConfiguration();
    config.setAllowedOrigins(List.copyOf(properties.getAllowedOrigins()));
    config.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
    config.setAllowedHeaders(
        List.of(
            "Authorization",
            "Content-Type",
            "Accept",
            "Idempotency-Key",
            "X-Request-Id",
            "X-Forwarded-For"));
    config.setMaxAge(3600L);

    source.registerCorsConfiguration("/**", config);
    return source;
  }
}
