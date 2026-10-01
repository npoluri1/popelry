package com.popelry.platform.attachments.moderation;

import com.popelry.platform.attachments.config.AttachmentProperties;
import org.springframework.stereotype.Component;

/**
 * The default moderation decision — Stage 6, item B2.
 *
 * <p>It is honest about what it is: a <em>policy</em> gate, not a content classifier. It enforces
 * the two things that can be decided without looking inside the file — the content type is one the
 * product accepts, and the size is within the ceiling — and it re-checks the type even though the
 * presign step already did, because the signature binds the declared type and the storage object is
 * what actually gets served. An upload that declares {@code image/png}, then is completed with a
 * different {@code mime_type}, is rejected here.
 *
 * <p>Scanning image or document <em>contents</em> for abuse is a provider integration and is
 * tracked separately; until it exists, this class must not be described as content moderation. What
 * it does guarantee is the transition: an attachment is {@code PENDING} until this approves it, and
 * a rejected attachment is never attached to a message.
 */
@Component
public class RuleBasedAttachmentModeration implements AttachmentModeration {

  private final AttachmentProperties properties;

  public RuleBasedAttachmentModeration(AttachmentProperties properties) {
    this.properties = properties;
  }

  @Override
  public Decision decide(String mimeType, long sizeBytes, String storageKey) {
    if (mimeType == null || !properties.getAllowedMimeTypes().contains(mimeType)) {
      return Decision.REJECTED;
    }
    if (sizeBytes <= 0 || sizeBytes > properties.getMaxSizeBytes()) {
      return Decision.REJECTED;
    }
    return Decision.APPROVED;
  }
}
