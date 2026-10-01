package com.popelry.platform.auth.service;

/**
 * Delivers a one-time password.
 *
 * <p>An interface rather than a direct SMS call so the generation and verification logic — which is
 * where the security actually lives — can be tested without a provider, and so swapping SMS vendors
 * is a bean change. The default implementation logs; a deployed environment provides a real one.
 */
public interface OtpSender {

  /**
   * @param countryCode ISO country code, so the sender can pick the right route
   * @param phone E.164 number
   * @param purpose why the code was requested — it changes the message text
   * @param code the code, in the clear, only at this boundary
   */
  void send(String countryCode, String phone, String purpose, String code);
}
