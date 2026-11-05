package com.popelry.platform.notification.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.popelry.platform.notification.repository.DeviceTokenRepository;
import com.popelry.platform.notification.repository.DeviceTokenRepository.DeviceToken;
import com.popelry.platform.notification.repository.NotificationRepository;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Device registration and push delivery — Stage 7, item C1.
 *
 * <p>Two jobs, deliberately in one place because they share one invariant: a notification is
 * <em>recorded before it is sent</em>, and its row is advanced to match what actually happened. A
 * push with no registered device is left {@code PENDING} rather than marked sent — it was enqueued,
 * not delivered, and a later dispatch (or the registration that follows) can still pick it up. That
 * distinction is the difference between "we think we told the user" and "we did".
 */
@Service
public class NotificationService {

  private static final Logger log = LoggerFactory.getLogger(NotificationService.class);

  private final NotificationRepository notifications;
  private final DeviceTokenRepository deviceTokens;
  private final PushDispatcher dispatcher;
  private final ObjectMapper objectMapper;

  public NotificationService(
      NotificationRepository notifications,
      DeviceTokenRepository deviceTokens,
      PushSender pushSender,
      ObjectMapper objectMapper) {
    this.notifications = notifications;
    this.deviceTokens = deviceTokens;
    this.dispatcher = new PushDispatcher(pushSender);
    this.objectMapper = objectMapper;
  }

  /** Registers or refreshes this device's push token. Idempotent by token. */
  public UUID registerDevice(
      UUID userId, String platform, String token, String locale, String appVersion) {
    String normalisedPlatform = platform == null ? "" : platform.trim().toUpperCase(Locale.ROOT);
    return deviceTokens.upsert(userId, normalisedPlatform, token, locale, appVersion);
  }

  /** Revokes a token the caller owns. Unknown or already-revoked tokens are a no-op. */
  public boolean revokeDevice(UUID userId, String token) {
    return deviceTokens.revoke(userId, token) > 0;
  }

  /**
   * Records a push and fans it out to the user's live devices.
   *
   * @return the notification id plus what the dispatch did, so a caller (and a test) can assert the
   *     outcome without reading the table
   */
  @Transactional
  public PushOutcome push(
      UUID userId, String templateCode, String title, String body, Map<String, String> data) {
    if (userId == null) {
      throw new IllegalArgumentException("A notification needs a recipient");
    }
    UUID id = notifications.insert(userId, "PUSH", templateCode, json(data));

    List<DeviceToken> tokens = deviceTokens.activeFor(userId);
    PushSender.PushMessage template =
        new PushSender.PushMessage(
            null, null, templateCode, title, body, data == null ? Map.of() : data);
    PushDispatcher.PushSummary summary = dispatcher.dispatch(tokens, template);

    if (summary.attempted() == 0) {
      // No device to address. Leave it PENDING: marking it SENT would be a claim we cannot support.
      log.debug("push {} enqueued for {} with no registered device", id, userId);
    } else if (summary.anyDelivered()) {
      notifications.markSent(id);
    } else {
      notifications.markFailed(id);
    }
    return new PushOutcome(
        id, summary.attempted(), summary.delivered(), summary.failed(), summary.provider());
  }

  private String json(Map<String, String> payload) {
    try {
      return objectMapper.writeValueAsString(payload == null ? Map.of() : payload);
    } catch (JsonProcessingException cannotHappen) {
      throw new IllegalStateException("notification payload is not serialisable", cannotHappen);
    }
  }

  public record PushOutcome(
      UUID notificationId, int attempted, int delivered, int failed, String provider) {}
}
