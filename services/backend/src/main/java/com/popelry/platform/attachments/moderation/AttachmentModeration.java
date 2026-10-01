package com.popelry.platform.attachments.moderation;

/**
 * Decides whether an uploaded attachment may be shown — Stage 6, item B2.
 *
 * <p>An interface so the decision can start as a rule and become a model call without the service
 * layer changing. The upload is always created in a non-displayable state and only becomes visible
 * once this returns {@link Decision#APPROVED}: an attachment that is never moderated is never
 * shown, which is the safe default.
 */
public interface AttachmentModeration {

  Decision decide(String mimeType, long sizeBytes, String storageKey);

  enum Decision {
    APPROVED,
    REJECTED
  }
}
