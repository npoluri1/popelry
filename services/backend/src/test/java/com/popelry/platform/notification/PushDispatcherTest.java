package com.popelry.platform.notification;

import static org.assertj.core.api.Assertions.assertThat;

import com.popelry.platform.notification.repository.DeviceTokenRepository.DeviceToken;
import com.popelry.platform.notification.service.PushDispatcher;
import com.popelry.platform.notification.service.PushSender;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * Stage 7, item C1 — delivery fan-out.
 *
 * <p>The rule under test is that one bad device must never cost the user the others. That is a
 * property of the dispatcher, so it is tested with a fake sender and no Spring context: a token
 * that fails, a token that expires, and a provider that throws are each isolated to their own
 * device.
 */
class PushDispatcherTest {

  /** A sender whose behaviour per token is scripted by the test. */
  private static final class FakeSender implements PushSender {
    final List<PushSender.PushMessage> sent = new ArrayList<>();
    java.util.function.Predicate<String> delivers = token -> true;
    boolean throwsInstead = false;

    @Override
    public String provider() {
      return "fake";
    }

    @Override
    public PushResult send(PushMessage message) {
      sent.add(message);
      if (throwsInstead) {
        throw new IllegalStateException("provider down");
      }
      return delivers.test(message.token())
          ? PushResult.delivered(provider())
          : PushResult.failed(provider(), "token expired");
    }
  }

  private static DeviceToken device(String token) {
    return new DeviceToken(UUID.randomUUID(), token, "ANDROID");
  }

  private static PushSender.PushMessage template() {
    return new PushSender.PushMessage(
        null, null, "BOOKING_CONFIRMED", "Confirmed", "body", Map.of("booking_id", "b1"));
  }

  @Test
  @DisplayName("sends to every registered device and addresses each message to its token")
  void sendsToEveryDevice() {
    FakeSender sender = new FakeSender();
    PushDispatcher dispatcher = new PushDispatcher(sender);

    PushDispatcher.PushSummary summary =
        dispatcher.dispatch(List.of(device("tok-a"), device("tok-b")), template());

    assertThat(summary.attempted()).isEqualTo(2);
    assertThat(summary.delivered()).isEqualTo(2);
    assertThat(summary.failed()).isZero();
    assertThat(sender.sent)
        .extracting(PushSender.PushMessage::token)
        .containsExactly("tok-a", "tok-b");
    assertThat(sender.sent)
        .allSatisfy(message -> assertThat(message.platform()).isEqualTo("ANDROID"));
  }

  @Test
  @DisplayName("a refused device is counted but does not stop the others")
  void refusedDeviceDoesNotStopTheOthers() {
    FakeSender sender = new FakeSender();
    sender.delivers = token -> !token.equals("dead");
    PushDispatcher dispatcher = new PushDispatcher(sender);

    PushDispatcher.PushSummary summary =
        dispatcher.dispatch(List.of(device("dead"), device("live")), template());

    assertThat(summary.attempted()).isEqualTo(2);
    assertThat(summary.delivered()).isEqualTo(1);
    assertThat(summary.failed()).isEqualTo(1);
  }

  @Test
  @DisplayName("a provider that throws is counted, not propagated")
  void aThrowingProviderIsCounted() {
    FakeSender sender = new FakeSender();
    sender.throwsInstead = true;
    PushDispatcher dispatcher = new PushDispatcher(sender);

    PushDispatcher.PushSummary summary =
        dispatcher.dispatch(List.of(device("tok-a"), device("tok-b")), template());

    assertThat(summary.attempted()).isEqualTo(2);
    assertThat(summary.delivered()).isZero();
    assertThat(summary.failed()).isEqualTo(2);
  }
}
