package com.popelry.platform.consultation.api;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.popelry.platform.consultation.repository.MessageRepository;
import com.popelry.platform.consultation.repository.MessageRepository.ConsultationAccess;
import com.popelry.platform.consultation.repository.MessageRepository.MessageRow;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Conversation reads and writes for the realtime gateway — Stage 6, item B1.
 *
 * <p>The WebSocket gateway is a delivery service, not a system of record. It keeps no database
 * connection and owns no message state: every message it accepts is persisted here, and every
 * conversation it serves was authorized here. This is what makes the gateway survive a restart with
 * the transcript intact — the durable half is the same {@code messages} table the REST chat surface
 * already reads, so a reconnect over the socket and a {@code GET .../messages} replay return the
 * same rows in the same order.
 *
 * <p>Access is the shared service token enforced by {@link
 * com.popelry.platform.common.web.InternalServiceAuthFilter} on every {@code /internal/**} path —
 * there is no per-controller check here on purpose, and no customer principal, which is why the
 * append endpoint takes the sender id in the body and re-validates it against the consultation
 * before writing. A gateway that asks to append on behalf of a non-participant is refused exactly
 * as a customer would be.
 *
 * <p>Keyed by booking id, not consultation id. The client knows the booking; the consultation is an
 * internal consequence of it, and {@code messages} already resolves the mapping.
 */
@RestController
@RequestMapping("/internal/chat/bookings/{bookingId}")
public class ChatInternalController {

  private final MessageRepository messages;

  public ChatInternalController(MessageRepository messages) {
    this.messages = messages;
  }

  /**
   * Who is in the conversation, and the highest sequence already stored.
   *
   * <p>One call answers both questions the gateway asks on a join: whether this socket may hear the
   * room, and where the room currently ends. Splitting them would make the join path two round
   * trips with a race between them.
   */
  @GetMapping("/participants")
  public ResponseEntity<ParticipantsView> participants(@PathVariable UUID bookingId) {
    ConsultationAccess consultation = messages.consultation(bookingId).orElse(null);
    if (consultation == null) {
      return ResponseEntity.status(HttpStatus.NOT_FOUND).build();
    }
    return ResponseEntity.ok(
        new ParticipantsView(
            List.of(consultation.customerId().toString(), consultation.expertUserId().toString()),
            messages.currentSeq(consultation.consultationId())));
  }

  /**
   * Messages strictly after {@code after_sequence}, oldest first — the replay contract the socket's
   * {@code resume} frame and the REST endpoint share.
   */
  @GetMapping("/messages")
  public ResponseEntity<List<MessageView>> messages(
      @PathVariable UUID bookingId,
      @RequestParam(name = "after_sequence", defaultValue = "0") long afterSequence,
      @RequestParam(name = "limit", defaultValue = "200") int limit) {
    ConsultationAccess consultation = messages.consultation(bookingId).orElse(null);
    if (consultation == null) {
      return ResponseEntity.status(HttpStatus.NOT_FOUND).build();
    }
    List<MessageRow> rows =
        afterSequence <= 0
            ? messages.recent(consultation.consultationId(), limit)
            : messages.after(consultation.consultationId(), afterSequence, limit);
    return ResponseEntity.ok(rows.stream().map(MessageView::of).toList());
  }

  /**
   * Persists one message from the gateway and returns its server-assigned identity.
   *
   * <p>The sender is re-checked against the consultation here, not trusted from the socket: the
   * gateway already authorized the subscription, but an authorization performed for a read is not a
   * write permission, and the two must not be conflated.
   */
  @PostMapping("/messages")
  public ResponseEntity<AppendedView> append(
      @PathVariable UUID bookingId, @RequestBody AppendRequest request) {
    if (request.senderId() == null || request.body() == null || request.body().isBlank()) {
      return ResponseEntity.badRequest().build();
    }
    if (request.body().length() > 4000) {
      return ResponseEntity.badRequest().build();
    }
    ConsultationAccess consultation = messages.consultation(bookingId).orElse(null);
    if (consultation == null) {
      return ResponseEntity.status(HttpStatus.NOT_FOUND).build();
    }
    if (!consultation.involves(request.senderId())) {
      return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
    }

    MessageRow row =
        messages.insertReturning(
            consultation.consultationId(), request.senderId(), "TEXT", request.body());
    return ResponseEntity.status(HttpStatus.CREATED).body(AppendedView.of(row));
  }

  // ------------------------------------------------------------------ payloads

  public record ParticipantsView(
      List<String> participants, @JsonProperty("current_seq") long currentSeq) {}

  public record AppendRequest(
      @JsonProperty("sender_id") UUID senderId,
      String body,
      @JsonProperty("client_id") String clientId) {}

  public record AppendedView(
      UUID id,
      @JsonProperty("sequence_no") long sequenceNo,
      @JsonProperty("created_at") Instant createdAt) {

    static AppendedView of(MessageRow row) {
      return new AppendedView(row.id(), row.sequenceNo(), row.createdAt());
    }
  }

  public record MessageView(
      UUID id,
      @JsonProperty("sender_id") UUID senderId,
      String body,
      @JsonProperty("sequence_no") long sequenceNo,
      @JsonProperty("created_at") Instant createdAt) {

    static MessageView of(MessageRow row) {
      return new MessageView(
          row.id(), row.senderId(), row.body(), row.sequenceNo(), row.createdAt());
    }
  }
}
