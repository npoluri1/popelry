package com.popelry.platform.common.error;

/** Stable API error codes. Clients branch on these, so renaming one is a breaking change. */
public enum ErrorCode {
  VALIDATION_ERROR(400),
  INVALID_STATE_TRANSITION(400),
  UNSUPPORTED_COUNTRY(400),
  CATEGORY_NOT_ENABLED(400),
  PRICING_NOT_CONFIGURED(400),

  UNAUTHENTICATED(401),
  TOKEN_EXPIRED(401),
  REFRESH_TOKEN_REUSE(401),
  MFA_REQUIRED(401),

  FORBIDDEN(403),
  RESOURCE_NOT_IN_SCOPE(403),
  EXPERT_NOT_VERIFIED(403),
  AI_TOOL_NOT_PERMITTED(403),

  NOT_FOUND(404),

  DUPLICATE_REQUEST(409),
  CONCURRENT_MODIFICATION(409),
  LEDGER_IMBALANCE(409),
  // The requested time is not inside any window the expert offered, or falls in an explicit
  // block. Distinct from VALIDATION_ERROR because the client's payload is well-formed — the
  // slot simply is not available, and a client should offer another time rather than fix a field.
  SLOT_UNAVAILABLE(409),

  SAFETY_BLOCKED(422),
  EMERGENCY_DETECTED(422),
  CONTENT_MODERATION_FAILED(422),
  REGULATED_CATEGORY_REQUIRES_CREDENTIALS(422),

  RATE_LIMITED(429),
  AI_QUOTA_EXCEEDED(429),

  INTERNAL_ERROR(500),
  UPSTREAM_PROVIDER_ERROR(502),
  SERVICE_UNAVAILABLE(503),
  UPSTREAM_TIMEOUT(504);

  private final int httpStatus;

  ErrorCode(int httpStatus) {
    this.httpStatus = httpStatus;
  }

  public int httpStatus() {
    return httpStatus;
  }
}
