package com.popelry.platform.common.web;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.popelry.platform.common.error.ApiErrorResponse;
import com.popelry.platform.common.error.ErrorCode;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Map;
import org.springframework.http.MediaType;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.security.web.access.AccessDeniedHandler;
import org.springframework.stereotype.Component;

/**
 * Writes the documented error envelope for authentication and authorization failures.
 *
 * <p>Spring Security's defaults return an empty body with the right status. That is fine for a
 * browser and useless for a client that branches on {@code error.code} — a mobile app receiving a
 * bare 401 cannot tell "the token expired, refresh it" from "the token is for the wrong audience",
 * which are different actions.
 */
@Component
public class JsonAuthErrorHandler implements AuthenticationEntryPoint, AccessDeniedHandler {

  private final ObjectMapper objectMapper;

  public JsonAuthErrorHandler(ObjectMapper objectMapper) {
    this.objectMapper = objectMapper;
  }

  @Override
  public void commence(
      HttpServletRequest request, HttpServletResponse response, AuthenticationException ex)
      throws IOException {
    write(response, ErrorCode.UNAUTHENTICATED, "Authentication is required for this request");
  }

  @Override
  public void handle(
      HttpServletRequest request, HttpServletResponse response, AccessDeniedException ex)
      throws IOException {
    write(response, ErrorCode.FORBIDDEN, "You do not have access to this resource");
  }

  private void write(HttpServletResponse response, ErrorCode code, String message)
      throws IOException {
    response.setStatus(code.httpStatus());
    response.setContentType(MediaType.APPLICATION_JSON_VALUE);
    objectMapper.writeValue(
        response.getOutputStream(), ApiErrorResponse.of(code, message, Map.of()));
  }
}
