package com.popelry.platform.common.error;

import com.popelry.platform.common.error.ApiErrorResponse.FieldError;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.servlet.resource.NoResourceFoundException;

/**
 * One place where a thrown exception becomes a documented error envelope.
 *
 * <p>Without this, a {@link BusinessRuleException} surfaced as a Spring default 500 body — the
 * application knew exactly what went wrong (a stable {@link ErrorCode}) and the client was told
 * "Internal Server Error". The rule is that anything the client is expected to branch on is a 4xx
 * with a code, and only genuine faults are 500s.
 */
@RestControllerAdvice
public class ApiExceptionHandler {

  private static final Logger log = LoggerFactory.getLogger(ApiExceptionHandler.class);

  @ExceptionHandler(BusinessRuleException.class)
  public ResponseEntity<ApiErrorResponse> handleBusinessRule(BusinessRuleException ex) {
    ErrorCode code = ex.getCode();
    return ResponseEntity.status(code.httpStatus())
        .body(ApiErrorResponse.of(code, ex.getMessage(), ex.getMessageKey(), ex.getDetails()));
  }

  @ExceptionHandler(MethodArgumentNotValidException.class)
  public ResponseEntity<ApiErrorResponse> handleValidation(MethodArgumentNotValidException ex) {
    List<FieldError> fieldErrors =
        ex.getBindingResult().getFieldErrors().stream()
            .map(f -> new FieldError(f.getField(), f.getDefaultMessage()))
            .toList();
    return ResponseEntity.status(HttpStatus.BAD_REQUEST)
        .body(
            ApiErrorResponse.of(
                ErrorCode.VALIDATION_ERROR,
                "Request failed validation",
                "error.validation",
                Map.of(),
                fieldErrors));
  }

  @ExceptionHandler({
    HttpMessageNotReadableException.class,
    MissingServletRequestParameterException.class
  })
  public ResponseEntity<ApiErrorResponse> handleMalformed(Exception ex) {
    return ResponseEntity.status(HttpStatus.BAD_REQUEST)
        .body(
            ApiErrorResponse.of(
                ErrorCode.VALIDATION_ERROR,
                "Request body is missing or malformed",
                "error.malformed_request",
                Map.of()));
  }

  /**
   * Method-security refusals.
   *
   * <p>Without this, {@code @PreAuthorize} denials fall through to the generic handler below and
   * are reported as 500s — a security control that turns a 403 into a page-worthy error, and a test
   * suite that would have to assert the wrong thing.
   */
  @ExceptionHandler(org.springframework.security.access.AccessDeniedException.class)
  public ResponseEntity<ApiErrorResponse> handleAccessDenied(
      org.springframework.security.access.AccessDeniedException ex) {
    return ResponseEntity.status(HttpStatus.FORBIDDEN)
        .body(
            ApiErrorResponse.of(
                ErrorCode.FORBIDDEN,
                "You do not have access to this resource",
                "error.forbidden",
                Map.of()));
  }

  /**
   * A database constraint that the application did not already anticipate.
   *
   * <p>Mapped to 409 rather than 500 because nearly every such violation in this schema is a unique
   * index doing its job — two identical availability slots, a duplicate taxonomy key, a repeated
   * role grant. Those are conflicts the caller can resolve, and reporting them as a server fault
   * sends the client to a retry loop and an engineer to a page that is not a page.
   *
   * <p>The constraint name is not returned. It is useful to us and describes internal structure to
   * everyone else; the request id in the envelope is what ties this response to the log line.
   */
  @ExceptionHandler(org.springframework.dao.DataIntegrityViolationException.class)
  public ResponseEntity<ApiErrorResponse> handleDataIntegrity(
      org.springframework.dao.DataIntegrityViolationException ex) {
    log.info("Constraint violation: {}", ex.getMostSpecificCause().getMessage());
    return ResponseEntity.status(HttpStatus.CONFLICT)
        .body(
            ApiErrorResponse.of(
                ErrorCode.DUPLICATE_REQUEST,
                "That change conflicts with something that already exists",
                "error.conflict",
                Map.of()));
  }

  @ExceptionHandler(NoResourceFoundException.class)
  public ResponseEntity<ApiErrorResponse> handleNotFound(NoResourceFoundException ex) {
    return ResponseEntity.status(HttpStatus.NOT_FOUND)
        .body(
            ApiErrorResponse.of(
                ErrorCode.NOT_FOUND, "Resource not found", "error.not_found", Map.of()));
  }

  /**
   * A path variable or query parameter whose value cannot be converted to its declared type — an
   * expert id that is not a UUID, a {@code limit} that is not a number.
   *
   * <p>Without this it is an unhandled exception and becomes a 500. The value is the client's, so
   * the fault is the client's: a 400 with a stable code, not a server error. This is what a request
   * for {@code /v1/experts/exp_aarav} now returns — 400, rather than the 401 it used to get when
   * the public matcher refused a malformed id.
   */
  @ExceptionHandler(
      org.springframework.web.method.annotation.MethodArgumentTypeMismatchException.class)
  public ResponseEntity<ApiErrorResponse> handleTypeMismatch(
      org.springframework.web.method.annotation.MethodArgumentTypeMismatchException ex) {
    return ResponseEntity.status(HttpStatus.BAD_REQUEST)
        .body(
            ApiErrorResponse.of(
                ErrorCode.VALIDATION_ERROR,
                "The value for '" + ex.getName() + "' is not in the expected format",
                "error.invalid_format",
                Map.of()));
  }

  /**
   * The last resort. Logs the fault with its request id and returns no detail: a stack trace or a
   * SQL fragment in a response body is an information disclosure, and the request id is enough for
   * an engineer to find the log line.
   */
  @ExceptionHandler(Exception.class)
  public ResponseEntity<ApiErrorResponse> handleUnexpected(Exception ex) {
    log.error("Unhandled exception", ex);
    return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
        .body(
            ApiErrorResponse.of(
                ErrorCode.INTERNAL_ERROR, "Something went wrong", "error.internal", Map.of()));
  }
}
