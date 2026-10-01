package com.popelry.platform.payment.webhook;

import com.popelry.platform.common.error.ErrorCode;

/**
 * A webhook that failed verification or arrived unactionable.
 *
 * <p>Deliberately a distinct type rather than a {@code BusinessRuleException}: the controller
 * answers it with a plain 400 and no envelope, because this response goes back to a payment
 * provider, not to a popelry client — an envelope's field names are our contract with ourselves,
 * and a provider neither reads nor cares about them.
 */
public class WebhookAuthenticationException extends RuntimeException {

  private final ErrorCode code;

  public WebhookAuthenticationException(String message) {
    this(message, ErrorCode.FORBIDDEN);
  }

  public WebhookAuthenticationException(String message, ErrorCode code) {
    super(message);
    this.code = code;
  }

  public ErrorCode getCode() {
    return code;
  }
}
