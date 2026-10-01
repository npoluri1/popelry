package com.popelry.platform.common.web;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.popelry.platform.auth.TokenCodec;
import com.popelry.platform.common.error.ApiErrorResponse;
import com.popelry.platform.common.error.ErrorCode;
import com.popelry.platform.config.InternalAuthProperties;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Map;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Requires a shared service token on every {@code /internal/**} call.
 *
 * <p>Why a filter and not a check in each controller: the gap this closes is a property of the
 * <em>surface</em>, not of one endpoint. A per-controller check is the pattern that produced the
 * problem — the catalog endpoint had one, the next internal endpoint did not, and the security
 * config permitted the whole prefix. Putting it here means a new internal endpoint is protected by
 * default and cannot be forgotten.
 *
 * <p>{@code /internal/dev/**} is excluded on purpose: the dev token endpoint has its own gate
 * (enabled only in local/test, plus its own secret) and is how the booking seam mints a local
 * session. It is disabled by configuration anywhere else.
 *
 * <p>Comparison is constant time. A shared secret compared with {@code equals} leaks its matching
 * prefix through response timing, which is enough to recover a short token byte by byte.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 10)
public class InternalServiceAuthFilter extends OncePerRequestFilter {

  static final String HEADER = "X-Internal-Call";

  private final InternalAuthProperties properties;
  private final ObjectMapper objectMapper;

  public InternalServiceAuthFilter(InternalAuthProperties properties, ObjectMapper objectMapper) {
    this.properties = properties;
    this.objectMapper = objectMapper;
  }

  @Override
  protected boolean shouldNotFilter(HttpServletRequest request) {
    String path = request.getRequestURI();
    return !path.startsWith("/internal/") || path.startsWith("/internal/dev/");
  }

  @Override
  protected void doFilterInternal(
      HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws ServletException, IOException {
    String expected = properties.getServiceToken();
    String presented = request.getHeader(HEADER);

    // Both conditions matter. A blank configured token means "not configured", which refuses every
    // caller rather than accepting an empty header — otherwise forgetting the secret would silently
    // open the surface to a request that simply omits the header.
    boolean configured = expected != null && !expected.isBlank();
    boolean authorised =
        configured && presented != null && TokenCodec.constantTimeEquals(presented, expected);

    if (!authorised) {
      response.setStatus(ErrorCode.FORBIDDEN.httpStatus());
      response.setContentType(MediaType.APPLICATION_JSON_VALUE);
      objectMapper.writeValue(
          response.getOutputStream(),
          ApiErrorResponse.of(
              ErrorCode.FORBIDDEN,
              "A valid service credential is required for internal endpoints",
              Map.of()));
      return;
    }

    chain.doFilter(request, response);
  }
}
