package com.popelry.platform.common.error;

import java.util.Map;

/**
 * A rule violation that is expected in normal operation — a state machine rejection, a duplicate
 * request, a blocked safety case. Distinct from {@code InternalError} so it maps to a 4xx with a
 * stable code rather than a 500 that pages someone.
 */
public class BusinessRuleException extends RuntimeException {

  private final ErrorCode code;
  private final transient Map<String, Object> details;
  private final String messageKey;

  public BusinessRuleException(ErrorCode code, String message) {
    this(code, message, Map.of(), null);
  }

  public BusinessRuleException(ErrorCode code, String message, Map<String, Object> details) {
    this(code, message, details, null);
  }

  /**
   * The common case once localisation landed: a code, an English message, and the key the clients
   * translate from. Separate from the {@code Map} overload above because the two are genuinely
   * different concepts that happen to both take three arguments — passing {@code null} here means
   * "no key" and passing {@code null} there means "no details", and the compiler is the only thing
   * that keeps those apart.
   */
  public BusinessRuleException(ErrorCode code, String message, String messageKey) {
    this(code, message, Map.of(), messageKey);
  }

  public BusinessRuleException(
      ErrorCode code, String message, Map<String, Object> details, String messageKey) {
    this(code, message, details, messageKey, null);
  }

  /**
   * Carries a cause.
   *
   * <p>Exists because the class had no way to attach one, which forced every serialisation or
   * reflection failure into a bare {@code RuntimeException} and lost the request id from the
   * response. The cause stays in the log, never in the body: the exception is rendered to the
   * caller as a code and a generic message, and {@code getCause()} is for the handler, not the
   * response.
   */
  public BusinessRuleException(ErrorCode code, String message, Throwable cause, String messageKey) {
    this(code, message, Map.of(), messageKey, cause);
  }

  private BusinessRuleException(
      ErrorCode code,
      String message,
      Map<String, Object> details,
      String messageKey,
      Throwable cause) {
    super(message, cause);
    this.code = code;
    this.details = details == null ? Map.of() : Map.copyOf(details);
    this.messageKey = messageKey;
  }

  public ErrorCode getCode() {
    return code;
  }

  public Map<String, Object> getDetails() {
    return details;
  }

  public String getMessageKey() {
    return messageKey;
  }
}
