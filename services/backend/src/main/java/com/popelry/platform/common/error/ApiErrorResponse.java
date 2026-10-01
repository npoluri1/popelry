package com.popelry.platform.common.error;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonProperty;
import java.time.Instant;
import java.util.List;
import java.util.Map;

/**
 * The standard error envelope from API_SPEC §1.
 *
 * <p>Clients branch on {@code error.code}, which is why {@link ErrorCode} is an enum rather than a
 * string assembled at each throw site: a renamed code is a breaking change, and it should be
 * visible as one in a diff.
 */
public record ApiErrorResponse(boolean success, ApiError error, Meta meta) {

  public static ApiErrorResponse of(ErrorCode code, String message, Map<String, Object> details) {
    return new ApiErrorResponse(
        false, new ApiError(code.name(), message, details, List.of()), Meta.now());
  }

  public static ApiErrorResponse of(ErrorCode code, String message, List<FieldError> fieldErrors) {
    return new ApiErrorResponse(
        false, new ApiError(code.name(), message, Map.of(), fieldErrors), Meta.now());
  }

  @JsonInclude(JsonInclude.Include.NON_EMPTY)
  public record ApiError(
      String code, String message, Map<String, Object> details, List<FieldError> fieldErrors) {}

  public record FieldError(String field, String reason) {}

  public record Meta(@JsonProperty("request_id") String requestId, Instant timestamp) {
    static Meta now() {
      return new Meta(org.slf4j.MDC.get("requestId"), Instant.now());
    }
  }
}
