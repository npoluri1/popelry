package com.popelry.platform.config;

import com.popelry.platform.auth.RoleAwareJwtAuthenticationConverter;
import com.popelry.platform.common.web.JsonAuthErrorHandler;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.server.PathContainer;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.header.writers.ReferrerPolicyHeaderWriter.ReferrerPolicy;
import org.springframework.security.web.util.matcher.RequestMatcher;
import org.springframework.web.util.pattern.PathPattern;
import org.springframework.web.util.pattern.PathPatternParser;

/**
 * HTTP security for the backend.
 *
 * <p>Before this class existed, {@code spring-boot-starter-security} was on the classpath with no
 * filter chain, so Spring Boot's default applied: HTTP Basic with a random password generated at
 * startup. Every endpoint returned 401, including the health check the ALB and the ECS task
 * definition depend on — a deployment that cannot report whether it is alive.
 */
@Configuration
@EnableWebSecurity
// Method security is what makes @PreAuthorize effective. Without it those annotations are inert
// comments, and a controller that looks role-gated is open.
@EnableMethodSecurity
public class SecurityConfig {

  /**
   * Service-to-service paths.
   *
   * <p>Permitted at the filter chain because there is no customer principal to authenticate — but
   * they are no longer open: {@link com.popelry.platform.common.web.InternalServiceAuthFilter}
   * requires a shared service token (constant-time) on every {@code /internal/**} path except
   * {@code /internal/dev/**}, which has its own gate. A blank token refuses every call, so an
   * environment that has not configured one fails loudly rather than accepting an anonymous caller.
   * This closes the gap that was recorded here: the boundary used to be the network alone.
   */
  private static final String[] INTERNAL_PATHS = {"/internal/**"};

  /** Probes and telemetry. A health endpoint behind auth is a health endpoint nobody can read. */
  private static final String[] PUBLIC_PATHS = {
    "/actuator/health",
    "/actuator/health/**",
    "/actuator/info",
    "/actuator/prometheus",
    "/v3/api-docs/**",
    "/swagger-ui/**",
    "/swagger-ui.html",
    // Published so an external verifier can validate our tokens. Contains public key material only.
    "/.well-known/jwks.json",
    // Catalogue browse is public. Someone decides they want help before they have an account, and
    // putting the category tree behind a login wall means the one page that explains the product is
    // the one page a visitor cannot see. These endpoints are reads of configuration — the same rows
    // for every caller, and no user data — so there is nothing to protect here.
    "/v1/catalog/**",
    // Provider webhooks. A payment provider cannot enroll in popelry auth, so these are permitted
    // at the filter chain and verified one layer down by HMAC signature — the verifier is the
    // security boundary, and nothing that fails it is persisted or applied. Staff-only replay and
    // the queue live under /v1/admin/** and keep normal authentication.
    "/v1/webhooks/payments/**",
    // Cost estimator (E1). Public because the expert profile is public: a visitor deciding
    // whether to register must be able to see what a consultation costs. It is a read of
    // configuration — the same rate the profile already shows — and it is display-only; the
    // booking re-prices server-side and no request body carries an amount.
    "/v1/pricing/**"
  };

  /**
   * Public expert reads.
   *
   * <p>This is a custom matcher rather than {@code /v1/experts/**} because that pattern would also
   * open {@code /v1/experts/me}, and the difference between "anyone may read a published expert's
   * card" and "anyone may read an expert's own unpublished draft" is one path segment.
   *
   * <p>The check is therefore structural: the detail or availability path matches, <em>and</em> the
   * id is not one of the reserved authenticated sub-resources.
   *
   * <p>The previous version of this matcher required the id to be a UUID, and that was wrong in a
   * way that misled clients: {@code GET /v1/experts/exp_aarav} — a malformed id, which is exactly
   * what a client sends when it passes one of the bundled seed ids — fell through to the
   * authenticated rule and returned {@code 401 UNAUTHENTICATED}. A caller that is reading a public
   * endpoint was told to authenticate, and authenticating would not have helped. The id is now
   * passed through to the controller; a value that cannot be a UUID becomes a 400 from the type
   * conversion, which is the truthful answer.
   *
   * <p>What must stay gated is the reserved segment, so {@code /v1/experts/me} still requires a
   * token. The set is explicit rather than a UUID test because the next non-UUID sub-resource is
   * what the UUID test was trying to anticipate — and it got the common case backwards.
   */
  private static final RequestMatcher PUBLIC_EXPERT_READS = publicExpertReads();

  /**
   * Path segments under {@code /v1/experts} that are authenticated sub-resources, not public reads.
   * Kept as a set so adding one is a one-line change and never a re-reasoning of the matcher.
   */
  private static final java.util.Set<String> RESERVED_EXPERT_SEGMENTS =
      java.util.Set.of("me", "apply");

  /**
   * The only endpoints reachable without a session.
   *
   * <p>Each one is an entrance: registration, credential exchange, OTP, refresh, and the MFA
   * step-up. Anything not listed here requires a valid access token, so forgetting an entry means a
   * 401 in testing rather than an open endpoint in production.
   */
  private static final String[] PUBLIC_AUTH_PATHS = {
    "/v1/auth/register",
    "/v1/auth/login",
    "/v1/auth/otp/request",
    "/v1/auth/otp/verify",
    "/v1/auth/social",
    "/v1/auth/refresh",
    "/v1/auth/mfa/verify",
    "/v1/auth/mfa/webauthn/assert/start",
    "/v1/auth/mfa/webauthn/assert/finish",
    // The AI front door, and the one public POST that spends money. It is open on purpose — a
    // visitor must be able to describe a problem before being asked to register — and the abuse
    // control is per-IP/per-user rate limiting enforced in IntakeController before the model is
    // called. Permitting the path here is not the same as leaving it unmetered.
    "/v1/intake"
  };

  @Bean
  SecurityFilterChain filterChain(
      HttpSecurity http, JwtDecoder jwtDecoder, JsonAuthErrorHandler errorHandler)
      throws Exception {
    http.csrf(csrf -> csrf.disable())
        // CORS from the CorsConfigurationSource bean. Without this the mobile web builds load but
        // cannot call the API: the browser's preflight is answered without the allow-origin header
        // and blocked. Inactive when no origins are configured (see CorsConfiguration).
        .cors(Customizer.withDefaults())
        .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
        .authorizeHttpRequests(
            auth ->
                auth.requestMatchers(PUBLIC_PATHS)
                    .permitAll()
                    .requestMatchers(INTERNAL_PATHS)
                    .permitAll()
                    .requestMatchers(HttpMethod.GET, "/v1/experts")
                    .permitAll()
                    .requestMatchers(PUBLIC_EXPERT_READS)
                    .permitAll()
                    .requestMatchers(HttpMethod.POST, PUBLIC_AUTH_PATHS)
                    .permitAll()
                    .anyRequest()
                    .authenticated())
        .exceptionHandling(
            ex -> ex.authenticationEntryPoint(errorHandler).accessDeniedHandler(errorHandler))
        // The decoder is the in-process one from JwtConfiguration. Nothing is fetched over HTTP;
        // the
        // block this replaces configured the resource server against our own JWKS URL, which is why
        // authentication had never worked.
        .oauth2ResourceServer(
            oauth2 ->
                oauth2
                    .jwt(
                        jwt ->
                            jwt.decoder(jwtDecoder)
                                .jwtAuthenticationConverter(
                                    new RoleAwareJwtAuthenticationConverter()))
                    .authenticationEntryPoint(errorHandler))
        .headers(
            headers ->
                headers
                    .httpStrictTransportSecurity(
                        hsts -> hsts.includeSubDomains(true).maxAgeInSeconds(31536000))
                    .referrerPolicy(
                        referrer ->
                            referrer.policy(ReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN)));
    return http.build();
  }

  /** Builds the matcher described on {@link #PUBLIC_EXPERT_READS}. */
  private static RequestMatcher publicExpertReads() {
    PathPattern detail = PathPatternParser.defaultInstance.parse("/v1/experts/{expertId}");
    PathPattern slots =
        PathPatternParser.defaultInstance.parse("/v1/experts/{expertId}/availability");

    return request -> {
      if (!HttpMethod.GET.matches(request.getMethod())) {
        return false;
      }
      PathContainer path = PathContainer.parsePath(request.getRequestURI());
      if (slots.matches(path)) {
        return isPublicExpertId(slots.matchAndExtract(path).getUriVariables().get("expertId"));
      }
      if (detail.matches(path)) {
        return isPublicExpertId(detail.matchAndExtract(path).getUriVariables().get("expertId"));
      }
      return false;
    };
  }

  /**
   * Whether an expert id segment names a public read.
   *
   * <p>Every id is public except the reserved authenticated segments. Passing a malformed id
   * through is deliberate: it reaches the controller's {@code UUID} conversion, which answers 400,
   * rather than the security layer answering 401 for a request that needed no credential.
   */
  private static boolean isPublicExpertId(String value) {
    return value != null && !RESERVED_EXPERT_SEGMENTS.contains(value);
  }
}
