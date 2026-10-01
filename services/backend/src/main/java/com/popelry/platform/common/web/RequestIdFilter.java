package com.popelry.platform.common.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.UUID;
import org.slf4j.MDC;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Puts a request id on every request and every log line.
 *
 * <p>Every error the API returns carries a {@code meta.request_id}, and support reads logs by that
 * id. Accepting a client-supplied {@code X-Request-Id} is deliberate — it lets a mobile client
 * correlate its own retry with the server side — but it is only honoured when it looks like an id
 * rather than arbitrary text, because the value is echoed back into headers and logs.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class RequestIdFilter extends OncePerRequestFilter {

  public static final String HEADER = "X-Request-Id";
  private static final int MAX_LENGTH = 64;

  @Override
  protected void doFilterInternal(
      HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws ServletException, IOException {
    String candidate = request.getHeader(HEADER);
    String requestId = isSafe(candidate) ? candidate : UUID.randomUUID().toString();

    MDC.put("requestId", requestId);
    response.setHeader(HEADER, requestId);
    try {
      chain.doFilter(request, response);
    } finally {
      MDC.remove("requestId");
    }
  }

  private static boolean isSafe(String value) {
    if (value == null || value.isBlank() || value.length() > MAX_LENGTH) {
      return false;
    }
    return value.chars().allMatch(c -> Character.isLetterOrDigit(c) || c == '-' || c == '_');
  }
}
