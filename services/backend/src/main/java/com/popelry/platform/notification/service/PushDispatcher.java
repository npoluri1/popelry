package com.popelry.platform.notification.service;

import com.popelry.platform.notification.repository.DeviceTokenRepository.DeviceToken;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Fans one push out to a user's devices through a {@link PushSender}.
 *
 * <p>Kept separate from the persistence in {@code NotificationService} so the delivery rule — one
 * dead device must never stop the others, and a provider that throws is counted rather than
 * propagated — is testable without a database or a Spring context.
 */
public class PushDispatcher {

  private static final Logger log = LoggerFactory.getLogger(PushDispatcher.class);

  private final PushSender sender;

  public PushDispatcher(PushSender sender) {
    this.sender = sender;
  }

  /** Sends {@code template} to every token; returns the outcome for the notification row. */
  public PushSummary dispatch(List<DeviceToken> tokens, PushSender.PushMessage template) {
    int delivered = 0;
    int failed = 0;
    for (DeviceToken token : tokens) {
      try {
        PushSender.PushResult result =
            sender.send(template.to(token.token(), token.platform()));
        if (result.delivered()) {
          delivered++;
        } else {
          failed++;
          log.debug(
              "push not delivered for device {} ({}): {}",
              token.id(),
              token.platform(),
              result.detail());
        }
      } catch (RuntimeException providerFailure) {
        // A provider outage or a malformed token is recorded and skipped. Rethrowing here would
        // abort the loop and cost the user the devices that would have worked.
        failed++;
        log.warn(
            "push delivery threw for device {} ({}): {}",
            token.id(),
            token.platform(),
            providerFailure.getMessage());
      }
    }
    return new PushSummary(tokens.size(), delivered, failed, sender.provider());
  }

  public record PushSummary(int attempted, int delivered, int failed, String provider) {

    public boolean anyDelivered() {
      return delivered > 0;
    }
  }
}
