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
        false, new ApiError(code.name(), message, null, details, List.of()), Meta.now());
  }

  public static ApiErrorResponse of(ErrorCode code, String message, List<FieldError> fieldErrors) {
    return new ApiErrorResponse(
        false, new ApiError(code.name(), message, null, Map.of(), fieldErrors), Meta.now());
  }

  /**
   * The same envelope, carrying the translation key.
   *
   * <p>{@code message} stays English and stays populated. The server is not a translation service
   * and the text is read by developers in logs and by anyone curling the API; {@code messageKey}
   * exists so the three clients can render the error in the user's language without parsing prose,
   * which is the only approach that reliably breaks.
   */
  public static ApiErrorResponse of(
      ErrorCode code, String message, String messageKey, Map<String, Object> details) {
    return new ApiErrorResponse(
        false, new ApiError(code.name(), message, messageKey, details, List.of()), Meta.now());
  }

  /** Key plus per-field detail — the shape validation failures need. */
  public static ApiErrorResponse of(
      ErrorCode code,
      String message,
      String messageKey,
      Map<String, Object> details,
      List<FieldError> fieldErrors) {
    return new ApiErrorResponse(
        false, new ApiError(code.name(), message, messageKey, details, fieldErrors), Meta.now());
  }

  /**
   * The error body.
   *
   * <p>Field order is the JSON field order, so {@code code} leads — it is what a client branches on
   * and it should be the first thing visible when someone reads a captured response.
   */
  @JsonInclude(JsonInclude.Include.NON_EMPTY)
  public record ApiError(
      String code,
      String message,
      /**
       * i18n key, e.g. {@code error.booking.slot_unavailable}. Omitted when the throw site set
       * none.
       *
       * <p>Annotated because the API is snake_case and this is not a name that survives a camelCase
       * fallback — {@code messageKey} on the wire would be the only such field in the envelope, and
       * a client reading {@code message_key} would silently render the English prose instead. Same
       * reason {@link #fieldErrors} is annotated below.
       */
      @JsonProperty("message_key") String messageKey,
      Map<String, Object> details,
      @JsonProperty("field_errors") List<FieldError> fieldErrors) {}

  public record FieldError(String field, String reason) {}

  public record Meta(@JsonProperty("request_id") String requestId, Instant timestamp) {
    static Meta now() {
      return new Meta(org.slf4j.MDC.get("requestId"), Instant.now());
    }
  }
}
