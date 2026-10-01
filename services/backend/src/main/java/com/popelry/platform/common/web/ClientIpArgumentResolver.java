package com.popelry.platform.common.web;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.core.MethodParameter;
import org.springframework.stereotype.Component;
import org.springframework.web.bind.support.WebDataBinderFactory;
import org.springframework.web.context.request.NativeWebRequest;
import org.springframework.web.method.support.HandlerMethodArgumentResolver;
import org.springframework.web.method.support.ModelAndViewContainer;

/**
 * Resolves {@link ClientIp}.
 *
 * <p>Takes the first entry of {@code X-Forwarded-For}, which is the client, and falls back to the
 * socket address. Returns null when neither yields a syntactically valid address, because the value
 * goes into an {@code inet} column and an unparseable one would abort an otherwise valid login.
 *
 * <p>The header is client-controlled and therefore not trustworthy for security decisions — a
 * client can send any value. It is used for audit context and rate-limit bucketing, both of which
 * are defensive rather than authoritative.
 */
@Component
public class ClientIpArgumentResolver implements HandlerMethodArgumentResolver {

  @Override
  public boolean supportsParameter(MethodParameter parameter) {
    return parameter.hasParameterAnnotation(ClientIp.class)
        && String.class.isAssignableFrom(parameter.getParameterType());
  }

  @Override
  public Object resolveArgument(
      MethodParameter parameter,
      ModelAndViewContainer mavContainer,
      NativeWebRequest webRequest,
      WebDataBinderFactory binderFactory) {
    HttpServletRequest request = webRequest.getNativeRequest(HttpServletRequest.class);
    if (request == null) {
      return null;
    }

    String forwarded = request.getHeader("X-Forwarded-For");
    if (forwarded != null && !forwarded.isBlank()) {
      String first = forwarded.split(",", 2)[0].trim();
      if (isValidAddress(first)) {
        return first;
      }
    }

    String remote = request.getRemoteAddr();
    return isValidAddress(remote) ? remote : null;
  }

  /** Cheap syntax check. A lookup would let a client make the server do DNS work. */
  private static boolean isValidAddress(String value) {
    if (value == null || value.isBlank() || value.length() > 45) {
      return false;
    }
    return value.matches("[0-9a-fA-F:.]+") && value.chars().anyMatch(c -> c == '.' || c == ':');
  }
}
