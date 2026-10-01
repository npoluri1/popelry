package com.popelry.platform.attachments.service;

import com.popelry.platform.attachments.config.AttachmentProperties;
import com.popelry.platform.attachments.moderation.AttachmentModeration;
import com.popelry.platform.attachments.repository.AttachmentRepository;
import com.popelry.platform.attachments.repository.AttachmentRepository.AttachmentRow;
import com.popelry.platform.attachments.storage.AttachmentStorage;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import com.popelry.platform.consultation.repository.MessageRepository;
import com.popelry.platform.consultation.repository.MessageRepository.ConsultationAccess;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;

/**
 * Attachment lifecycle — Stage 6, item B2.
 *
 * <p>The flow is deliberately three steps, because each one is a different kind of decision and
 * collapsing them is how an unmoderated file ends up visible:
 *
 * <ol>
 *   <li><b>Presign.</b> The server chooses the storage key, checks the declared type and size
 *       against policy, and writes a {@code PENDING} row. The client gets a URL that can only write
 *       to that one key.
 *   <li><b>Moderate.</b> On completion the server runs moderation and moves the row to {@code
 *       APPROVED} or {@code REJECTED}. Nothing is displayable before this.
 *   <li><b>Attach.</b> Only an {@code APPROVED}, owner-owned attachment can be linked to a message
 *       in the owner's own consultation.
 * </ol>
 *
 * <p>Every step re-establishes the participant check and the owner check. Passing the presign step
 * is not evidence of anything by the time attach runs.
 */
@Service
public class AttachmentService {

  private final AttachmentRepository attachments;
  private final AttachmentStorage storage;
  private final AttachmentModeration moderation;
  private final MessageRepository messages;
  private final AttachmentProperties properties;

  public AttachmentService(
      AttachmentRepository attachments,
      AttachmentStorage storage,
      AttachmentModeration moderation,
      MessageRepository messages,
      AttachmentProperties properties) {
    this.attachments = attachments;
    this.storage = storage;
    this.moderation = moderation;
    this.messages = messages;
    this.properties = properties;
  }

  /** Step 1 — validates policy and returns a signed upload target plus the pending row's id. */
  public PresignResult presign(
      UUID userId, UUID bookingId, String filename, String mimeType, long sizeBytes) {
    requireParticipant(userId, bookingId);
    if (filename == null || filename.isBlank()) {
      throw new BusinessRuleException(ErrorCode.VALIDATION_ERROR, "A filename is required");
    }
    if (mimeType == null || !properties.getAllowedMimeTypes().contains(mimeType)) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "Unsupported attachment type",
          Map.of("allowed", properties.getAllowedMimeTypes()));
    }
    if (sizeBytes <= 0 || sizeBytes > properties.getMaxSizeBytes()) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "Attachment exceeds the size limit",
          Map.of("max_size_bytes", properties.getMaxSizeBytes()));
    }

    UUID attachmentId = UUID.randomUUID();
    String storageKey = "attachments/" + bookingId + "/" + attachmentId + "/" + sanitise(filename);
    UUID rowId = attachments.create(userId, storageKey, mimeType, sizeBytes, null);
    AttachmentStorage.PresignedUpload upload =
        storage.presignUpload(storageKey, mimeType, properties.getUploadTtl());
    return new PresignResult(rowId, storageKey, upload.url(), upload.expiresAt());
  }

  /** Step 2 — moderation. PENDING becomes APPROVED or REJECTED, and nothing else. */
  public AttachmentRow complete(
      UUID userId, UUID bookingId, UUID attachmentId, String declaredMime) {
    requireParticipant(userId, bookingId);
    AttachmentRow row = requireOwned(userId, attachmentId);
    if (!"PENDING".equals(row.moderationStatus())) {
      return row;
    }
    // Prefer the type the client completes with only because it must match the stored declaration:
    // a mismatch is a rejection, not a silent overwrite.
    String mime = row.mimeType();
    if (declaredMime != null && !declaredMime.isBlank() && !declaredMime.equals(row.mimeType())) {
      attachments.markModerated(attachmentId, "REJECTED");
      return attachments.find(attachmentId).orElseThrow();
    }
    AttachmentModeration.Decision decision =
        moderation.decide(mime, row.sizeBytes(), row.storageKey());
    attachments.markModerated(attachmentId, decision.name());
    return attachments
        .find(attachmentId)
        .orElseThrow(() -> new IllegalStateException("attachment vanished during moderation"));
  }

  /** Step 3 — links an approved, owned attachment to a message in the owner's consultation. */
  public AttachmentRow attach(UUID userId, UUID bookingId, UUID attachmentId, UUID messageId) {
    requireParticipant(userId, bookingId);
    AttachmentRow row = requireOwned(userId, attachmentId);
    if (!"APPROVED".equals(row.moderationStatus())) {
      throw new BusinessRuleException(
          ErrorCode.CONTENT_MODERATION_FAILED,
          "Only a moderated, approved attachment can be attached",
          Map.of("moderation_status", row.moderationStatus()));
    }
    attachments.attachToMessage(attachmentId, messageId);
    return attachments.find(attachmentId).orElseThrow();
  }

  // ------------------------------------------------------------------ helpers

  private void requireParticipant(UUID userId, UUID bookingId) {
    ConsultationAccess consultation =
        messages
            .consultation(bookingId)
            .orElseThrow(
                () ->
                    new BusinessRuleException(
                        ErrorCode.NOT_FOUND,
                        "No conversation exists for this booking yet",
                        Map.of("booking_id", bookingId.toString())));
    if (!consultation.involves(userId)) {
      throw new BusinessRuleException(
          ErrorCode.FORBIDDEN,
          "You are not a participant in this conversation",
          Map.of("booking_id", bookingId.toString()));
    }
  }

  private AttachmentRow requireOwned(UUID userId, UUID attachmentId) {
    AttachmentRow row =
        attachments
            .find(attachmentId)
            .orElseThrow(
                () ->
                    new BusinessRuleException(
                        ErrorCode.NOT_FOUND,
                        "No such attachment",
                        Map.of("attachment_id", attachmentId.toString())));
    if (!row.ownerUserId().equals(userId)) {
      throw new BusinessRuleException(
          ErrorCode.FORBIDDEN,
          "You do not own this attachment",
          Map.of("attachment_id", attachmentId.toString()));
    }
    return row;
  }

  /** Keeps the key to a flat, predictable shape. The id in the path already makes it unique. */
  private static String sanitise(String filename) {
    String base = filename.replace('\\', '/');
    int slash = base.lastIndexOf('/');
    String name = slash >= 0 ? base.substring(slash + 1) : base;
    return name.replaceAll("[^A-Za-z0-9._-]", "_");
  }

  public record PresignResult(
      UUID attachmentId, String storageKey, String uploadUrl, Instant expiresAt) {}
}
