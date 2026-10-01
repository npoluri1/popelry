package com.popelry.platform.auth.service;

import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

/**
 * The default OTP sender.
 *
 * <p>It does not send anything; it logs the code so a developer can complete an OTP flow without an
 * SMS provider. Outside {@code local} and {@code test} it logs an error and drops the code instead,
 * because a live OTP in a log aggregator is an account takeover: anyone who can read logs can
 * complete the login.
 *
 * <p>Local delivery also records the last code per phone so the runnable web/mobile flows and the
 * integration tests have a way to obtain it. That record is bounded and only maintained when the
 * environment is {@code local} or {@code test}; the production path stores nothing.
 */
@Component
public class LoggingOtpSender implements OtpSender {

  private static final Logger log = LoggerFactory.getLogger(LoggingOtpSender.class);
  private static final Set<String> NON_PRODUCTION_PROFILES = Set.of("local", "test");
  private static final int MAX_REMEMBERED = 500;

  private final boolean nonProduction;
  private final ConcurrentHashMap<String, String> lastCodeByPhone = new ConcurrentHashMap<>();

  public LoggingOtpSender(Environment springEnvironment) {
    // Profile-based rather than a bespoke property: the deployment already declares its
    // environment through profiles, and a second source of truth is how "production" ends up true
    // in staging and the code gets logged.
    this.nonProduction =
        Set.of(springEnvironment.getActiveProfiles()).stream()
            .anyMatch(NON_PRODUCTION_PROFILES::contains);
  }

  @Override
  public void send(String countryCode, String phone, String purpose, String code) {
    if (!nonProduction) {
      log.error(
          "No OTP provider is configured, so the OTP for purpose {} was generated but not "
              + "delivered. Configure a sender before enabling OTP login outside local.",
          purpose);
      return;
    }

    log.info("OTP for {} ({}) is {} — local delivery only", mask(phone), purpose, code);
    if (lastCodeByPhone.size() > MAX_REMEMBERED) {
      lastCodeByPhone.clear();
    }
    lastCodeByPhone.put(phone, code);
  }

  /**
   * The most recent code sent to a phone, for local development and tests.
   *
   * @return null in a deployed environment
   */
  public String lastCodeFor(String phone) {
    return nonProduction ? lastCodeByPhone.get(phone) : null;
  }

  private static String mask(String phone) {
    if (phone == null || phone.length() < 4) {
      return "****";
    }
    return "****" + phone.substring(phone.length() - 4);
  }
}
