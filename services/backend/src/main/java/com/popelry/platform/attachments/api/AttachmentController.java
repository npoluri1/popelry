package com.popelry.platform.attachments.api;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.popelry.platform.attachments.repository.AttachmentRepository.AttachmentRow;
import com.popelry.platform.attachments.service.AttachmentService;
import com.popelry.platform.auth.AuthenticatedPrincipal;
import com.popelry.platform.common.web.ApiResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import java.time.Instant;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Attachments over HTTP — Stage 6, item B2.
 *
 * <p>Three endpoints that mirror the three steps of the lifecycle: presign, complete (moderate),
 * attach. Kept as separate calls on purpose — each is a distinct authorization event, and merging
 * them into one call would mean the moderation decision and the display decision happen without a
 * client-visible state in between.
 *
 * <p>All three are authenticated and scoped to a booking, so a caller must be a participant in that
 * conversation to do anything at all.
 */
@RestController
@RequestMapping("/v1/bookings/{bookingId}/attachments")
public class AttachmentController {

  private final AttachmentService attachments;

  public AttachmentController(AttachmentService attachments) {
    this.attachments = attachments;
  }

  @PostMapping("/presign")
  public ResponseEntity<ApiResponse<PresignView>> presign(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable UUID bookingId,
      @Valid @RequestBody PresignRequest request) {
    UUID userId = AuthenticatedPrincipal.from(jwt).userId();
    AttachmentService.PresignResult result =
        attachments.presign(
            userId, bookingId, request.filename(), request.mimeType(), request.sizeBytes());
    return ResponseEntity.status(HttpStatus.CREATED)
        .body(
            ApiResponse.ok(
                new PresignView(
                    result.attachmentId(),
                    result.storageKey(),
                    result.uploadUrl(),
                    result.expiresAt())));
  }

  @PostMapping("/{attachmentId}/complete")
  public ApiResponse<AttachmentView> complete(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable UUID bookingId,
      @PathVariable UUID attachmentId,
      @RequestBody(required = false) CompleteRequest request) {
    UUID userId = AuthenticatedPrincipal.from(jwt).userId();
    String declaredMime = request == null ? null : request.mimeType();
    return ApiResponse.ok(
        AttachmentView.of(attachments.complete(userId, bookingId, attachmentId, declaredMime)));
  }

  @PostMapping("/{attachmentId}/attach")
  public ApiResponse<AttachmentView> attach(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable UUID bookingId,
      @PathVariable UUID attachmentId,
      @Valid @RequestBody AttachRequest request) {
    UUID userId = AuthenticatedPrincipal.from(jwt).userId();
    return ApiResponse.ok(
        AttachmentView.of(
            attachments.attach(userId, bookingId, attachmentId, request.messageId())));
  }

  // ------------------------------------------------------------------ payloads

  public record PresignRequest(
      @NotBlank String filename,
      @JsonProperty("mime_type") @NotBlank String mimeType,
      @JsonProperty("size_bytes") long sizeBytes) {}

  public record CompleteRequest(@JsonProperty("mime_type") String mimeType) {}

  public record AttachRequest(@JsonProperty("message_id") UUID messageId) {}

  public record PresignView(
      @JsonProperty("attachment_id") UUID attachmentId,
      @JsonProperty("storage_key") String storageKey,
      @JsonProperty("upload_url") String uploadUrl,
      @JsonProperty("expires_at") Instant expiresAt) {}

  public record AttachmentView(
      UUID id,
      @JsonProperty("moderation_status") String moderationStatus,
      @JsonProperty("message_id") UUID messageId) {

    static AttachmentView of(AttachmentRow row) {
      return new AttachmentView(row.id(), row.moderationStatus(), row.messageId());
    }
  }
}
