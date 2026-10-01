package com.popelry.platform.notification;

import static org.assertj.core.api.Assertions.assertThat;

import com.popelry.platform.notification.service.NotificationService;
import com.popelry.platform.notification.service.PushSender;
import com.popelry.platform.support.ApiTestSupport;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * Stage 7, item C1 — the enqueue → dispatch → status path, with a fake sender.
 *
 * <p>{@code PushDispatcherTest} proves the fan-out rule in isolation. This proves the loop around
 * it: a token registered over HTTP, a push recorded before it is sent, and the notification's status
 * advanced to match what the sender actually did. The recording sender is the seam a real FCM or
 * APNs adapter slots into; substituting it here is what makes the delivery assertion possible
 * without a provider account.
 */
class NotificationPushTest extends ApiTestSupport {

  /** Replaces the logging sender for this context and records what it was asked to deliver. */
  @TestConfiguration
  static class RecordingSenderConfig {
    @Bean
    @Primary
    RecordingPushSender recordingPushSender() {
      return new RecordingPushSender();
    }
  }

  static class RecordingPushSender implements PushSender {
    final List<String> tokens = new ArrayList<>();

    @Override
    public String provider() {
      return "recording";
    }

    @Override
    public PushResult send(PushMessage message) {
      tokens.add(message.token());
      return PushResult.delivered(provider());
    }
  }

  @Autowired NotificationService notifications;
  @Autowired RecordingPushSender sender;
  @Autowired JdbcTemplate jdbc;

  @BeforeEach
  void resetSender() {
    // The recording sender is a singleton shared by the whole context, so its list survives across
    // test methods. Clear it, or the second test inherits the first test's devices.
    sender.tokens.clear();
  }

  @Test
  @DisplayName("a push reaches every registered device and the notification is marked sent")
  void deliversToRegisteredDevicesAndMarksSent() {
    Registered customer = register("IN", "en");
    registerToken(customer.accessToken(), "fcm-" + uniqueSuffix());
    registerToken(customer.accessToken(), "apns-" + uniqueSuffix());

    NotificationService.PushOutcome outcome =
        notifications.push(
            customer.userId(),
            "BOOKING_CONFIRMED",
            "Your booking is confirmed",
            "Tap to open it",
            Map.of("booking_id", "b1"));

    assertThat(outcome.attempted()).isEqualTo(2);
    assertThat(outcome.delivered()).isEqualTo(2);
    assertThat(outcome.provider()).isEqualTo("recording");
    assertThat(sender.tokens).hasSize(2);

    assertThat(statusOf(outcome.notificationId())).isEqualTo("SENT");
  }

  @Test
  @DisplayName("a push with no registered device is enqueued but left pending, not marked sent")
  void noDeviceLeavesTheNotificationPending() {
    Registered customer = register("IN", "en");

    NotificationService.PushOutcome outcome =
        notifications.push(
            customer.userId(), "BOOKING_CONFIRMED", "title", "body", Map.of("booking_id", "b2"));

    assertThat(outcome.attempted()).isZero();
    assertThat(outcome.delivered()).isZero();
    assertThat(sender.tokens).isEmpty();
    // Enqueued, but not delivered: saying "sent" here would be a claim we cannot support.
    assertThat(statusOf(outcome.notificationId())).isEqualTo("PENDING");
  }

  private void registerToken(String bearer, String token) {
    post(
        "/v1/notifications/device-tokens",
        Map.of("platform", "android", "token", token),
        bearer,
        HttpStatus.CREATED);
  }

  private String statusOf(java.util.UUID notificationId) {
    return jdbc.queryForObject(
        "SELECT status FROM notifications WHERE id = ?", String.class, notificationId);
  }
}
