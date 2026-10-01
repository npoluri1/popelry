package com.popelry.platform.notification.service;

import java.util.Map;

/**
 * Push transport abstraction — Stage 7, item C1.
 *
 * <p>FCM and APNs are provider decisions: they carry credentials, per-platform SDKs and — under
 * {@code MODEL_PROVIDER_SECURITY.md}, which applies the same treatment to any inbound provider — a
 * DPA and a residency answer. None of that is settled, so the platform sends through this interface
 * and ships only a local adapter. A deployed environment supplies a real adapter as a bean; nothing
 * above this line changes, which is the point of the seam.
 *
 * <p>{@link #send} must not throw for an ordinary provider refusal (an expired token, a rate limit):
 * a delivery that failed is data to record, not an exception that stops the fan-out to the user's
 * other devices. The dispatcher still defends against a provider that throws anyway.
 */
public interface PushSender {

  /** Stable name recorded on delivery attempts, e.g. {@code fcm}, {@code apns}, {@code logging}. */
  String provider();

  /** Sends one message to one device. */
  PushResult send(PushMessage message);

  /**
   * One push, before it is addressed to a device.
   *
   * <p>{@code token} and {@code platform} are filled in per device by {@link #to}; a template
   * carries them as null.
   */
  record PushMessage(
      String token,
      String platform,
      String templateCode,
      String title,
      String body,
      Map<String, String> data) {

    /** The same message addressed to a specific device. */
    public PushMessage to(String token, String platform) {
      return new PushMessage(token, platform, templateCode, title, body, data);
    }
  }

  record PushResult(boolean delivered, String provider, String detail) {

    public static PushResult delivered(String provider) {
      return new PushResult(true, provider, null);
    }

    public static PushResult failed(String provider, String detail) {
      return new PushResult(false, provider, detail);
    }
  }
}
