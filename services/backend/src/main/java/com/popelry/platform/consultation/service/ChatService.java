package com.popelry.platform.consultation.service;

import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import com.popelry.platform.consultation.repository.MessageRepository;
import com.popelry.platform.consultation.repository.MessageRepository.ConsultationAccess;
import com.popelry.platform.consultation.repository.MessageRepository.MessageRow;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.stereotype.Service;

/**
 * Conversation messaging — Stage 6.
 *
 * <p>The delivery model is at-least-once with client de-duplication: the client reconnects with the
 * last sequence number it rendered, and everything after it arrives in order. A message is never
 * edited or deleted here; a correction is a new message, which is what makes the transcript a
 * record both sides can reason about in a dispute.
 *
 * <p><b>Off-platform detection is a warning, not a block</b> (FSD §8.9). Phone numbers, emails and
 * external payment or chat links get a system warning appended to the response so the client can
 * render "for your protection, keep payment and communication on the platform" — without the
 * over-blocking that turns a legitimate "call me when you arrive" into a support ticket.
 */
@Service
public class ChatService {

  private static final int MAX_BODY_LENGTH = 4000;

  private static final Pattern PHONE =
      Pattern.compile("(?<!\\d)(?:\\+?\\d[\\d\\s-]{7,11})\\d(?!\\d)");
  private static final Pattern EMAIL = Pattern.compile("\\b[\\w.+-]+@[\\w-]+\\.[\\w.]+\\b");
  private static final Pattern EXTERNAL_LINK =
      Pattern.compile("(?i)\\b(?:wa\\.me|t\\.me|telegram|whatsapp|paytm|gpay|paypal)/?\\S*");

  private final MessageRepository messages;

  public ChatService(MessageRepository messages) {
    this.messages = messages;
  }

  public ChatView send(UUID senderId, UUID bookingId, String body) {
    if (body == null || body.isBlank()) {
      throw new BusinessRuleException(ErrorCode.VALIDATION_ERROR, "Message cannot be empty");
    }
    if (body.length() > MAX_BODY_LENGTH) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR, "Messages are limited to " + MAX_BODY_LENGTH + " characters");
    }

    ConsultationAccess consultation = consultationFor(bookingId);
    if (!consultation.involves(senderId)) {
      throw new BusinessRuleException(
          ErrorCode.FORBIDDEN,
          "You are not a participant in this conversation",
          Map.of("booking_id", bookingId.toString()));
    }

    List<String> warnings = offPlatformWarnings(body);
    UUID id = messages.insert(consultation.consultationId(), senderId, "TEXT", body);
    return new ChatView(id, warnings);
  }

  public List<MessageRow> replay(UUID userId, UUID bookingId, long afterSequence, int limit) {
    ConsultationAccess consultation = consultationFor(bookingId);
    if (!consultation.involves(userId)) {
      throw new BusinessRuleException(
          ErrorCode.FORBIDDEN,
          "You are not a participant in this conversation",
          Map.of("booking_id", bookingId.toString()));
    }
    if (afterSequence <= 0) {
      return messages.recent(consultation.consultationId(), limit);
    }
    return messages.after(consultation.consultationId(), afterSequence, limit);
  }

  // ------------------------------------------------------------------ helpers

  private ConsultationAccess consultationFor(UUID bookingId) {
    return messages
        .consultation(bookingId)
        .orElseThrow(
            () ->
                new BusinessRuleException(
                    ErrorCode.NOT_FOUND,
                    "No conversation exists for this booking yet — start the consultation first",
                    Map.of("booking_id", bookingId.toString())));
  }

  /** Warnings name the *kind* of contact attempt, never the detected value itself. */
  static List<String> offPlatformWarnings(String body) {
    java.util.List<String> warnings = new java.util.ArrayList<>();
    if (PHONE.matcher(body).find()) {
      warnings.add("PHONE_NUMBER_DETECTED");
    }
    if (EMAIL.matcher(body).find()) {
      warnings.add("EMAIL_DETECTED");
    }
    if (EXTERNAL_LINK.matcher(body).find()) {
      warnings.add("EXTERNAL_LINK_DETECTED");
    }
    return List.copyOf(warnings);
  }

  public record ChatView(UUID messageId, List<String> warnings) {}
}
