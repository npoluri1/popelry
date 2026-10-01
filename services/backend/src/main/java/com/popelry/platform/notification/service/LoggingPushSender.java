package com.popelry.platform.notification.service;

import java.util.Locale;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

/**
 * The local push adapter — Stage 7, item C1.
 *
 * <p>It writes the notification to the log and reports success so the whole device-token → dispatch
 * → status path is exercisable with no provider credentials. A deployed environment overrides it by
 * setting {@code popelry.push.provider} to {@code fcm} or {@code apns} and supplying that adapter;
 * with no adapter configured and no credentials, this is the honest default rather than a silent
 * no-op.
 *
 * <p>The token is never logged in full — a push token is a credential for delivering to a device,
 * and a log aggregator is not where it belongs. Only a short suffix is recorded.
 */
@Service
@ConditionalOnProperty(
    name = "popelry.push.provider",
    havingValue = "logging",
    matchIfMissing = true)
public class LoggingPushSender implements PushSender {

  private static final Logger log = LoggerFactory.getLogger(LoggingPushSender.class);

  @Override
  public String provider() {
    return "logging";
  }

  @Override
  public PushResult send(PushMessage message) {
    log.info(
        "push template={} platform={} device=…{}",
        message.templateCode(),
        message.platform(),
        suffix(message.token()));
    return PushResult.delivered("logging");
  }

  private static String suffix(String token) {
    if (token == null || token.length() <= 4) {
      return "????";
    }
    return token.substring(token.length() - 4).toUpperCase(Locale.ROOT);
  }
}
