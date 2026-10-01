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

  public BusinessRuleException(ErrorCode code, String message) {
    this(code, message, Map.of());
  }

  public BusinessRuleException(ErrorCode code, String message, Map<String, Object> details) {
    super(message);
    this.code = code;
    this.details = details == null ? Map.of() : Map.copyOf(details);
  }

  public ErrorCode getCode() {
    return code;
  }

  public Map<String, Object> getDetails() {
    return details;
  }
}
