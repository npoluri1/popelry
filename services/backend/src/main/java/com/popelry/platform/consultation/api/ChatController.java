package com.popelry.platform.consultation.api;

import com.popelry.platform.auth.AuthenticatedPrincipal;
import com.popelry.platform.common.ratelimit.RateLimitService;
import com.popelry.platform.common.web.ApiResponse;
import com.popelry.platform.consultation.service.ChatService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Conversation messaging over HTTP — Stage 6.
 *
 * <p>Transport today is request/response with sequence-based replay; the WebSocket gateway
 * (`services/realtime`) takes over live delivery in the Stage 7 cutover. The replay contract is the
 * part that must not change: last-seen sequence in, ordered messages out — the WebSocket layer
 * reuses exactly this seam, which is why it lives in the service and not in the controller.
 */
@RestController
@RequestMapping("/v1/bookings/{bookingId}/messages")
public class ChatController {

  private final ChatService chat;
  private final RateLimitService rateLimits;

  public ChatController(ChatService chat, RateLimitService rateLimits) {
    this.chat = chat;
    this.rateLimits = rateLimits;
  }

  @PostMapping
  public ApiResponse<Map<String, Object>> send(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable UUID bookingId,
      @Valid @RequestBody SendMessageRequest request) {
    UUID userId = AuthenticatedPrincipal.from(jwt).userId();
    // Per-user across all conversations, so opening more threads is not a way around the limit.
    rateLimits.enforceChatSend(userId);
    ChatService.ChatView sent = chat.send(userId, bookingId, request.body());
    return ApiResponse.ok(
        Map.of(
            "message_id", String.valueOf(sent.messageId()),
            "warnings", sent.warnings()));
  }

  /**
   * Replay after a disconnect.
   *
   * @param afterSequence the last sequence the client rendered; omitted or 0 returns the most
   *     recent window
   */
  @GetMapping
  public ApiResponse<List<MessageView>> replay(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable UUID bookingId,
      @RequestParam(name = "after_sequence", defaultValue = "0") long afterSequence,
      @RequestParam(name = "limit", defaultValue = "100") int limit) {
    List<com.popelry.platform.consultation.repository.MessageRepository.MessageRow> rows =
        chat.replay(AuthenticatedPrincipal.from(jwt).userId(), bookingId, afterSequence, limit);
    return ApiResponse.ok(rows.stream().map(MessageView::of).toList());
  }

  public record SendMessageRequest(@NotBlank @Size(max = 4000) String body) {}

  public record MessageView(
      UUID id,
      @com.fasterxml.jackson.annotation.JsonProperty("sender_id") UUID senderId,
      String type,
      String body,
      @com.fasterxml.jackson.annotation.JsonProperty("sequence_no") long sequenceNo,
      @com.fasterxml.jackson.annotation.JsonProperty("created_at") java.time.Instant createdAt) {

    static MessageView of(
        com.popelry.platform.consultation.repository.MessageRepository.MessageRow row) {
      return new MessageView(
          row.id(),
          row.senderId(),
          row.messageType(),
          row.body(),
          row.sequenceNo(),
          row.createdAt());
    }
  }
}
