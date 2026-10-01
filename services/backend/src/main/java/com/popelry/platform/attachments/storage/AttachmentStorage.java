package com.popelry.platform.attachments.storage;

import java.time.Duration;
import java.time.Instant;

/**
 * Where attachment bytes live — Stage 6, item B2.
 *
 * <p>An interface rather than a direct S3 call so the storage backend is a deployment decision: the
 * production implementation signs an S3 PUT, a self-hosted or test implementation can sign
 * something else, and the service layer neither knows nor cares. Swapping providers must not mean
 * touching the moderation or authorization logic.
 *
 * <p>Bytes never pass through the backend. A presigned URL is the whole contract: the client
 * uploads directly to storage, and the backend only ever stores a key.
 */
public interface AttachmentStorage {

  /** Whether a bucket is configured. When false, presign refuses rather than degrading. */
  boolean configured();

  /**
   * Signs an upload for one object key.
   *
   * @param storageKey the fully-resolved key the service chose (never client-supplied)
   * @param mimeType the content type bound into the signature, so a signed image cannot arrive as
   *     an executable
   * @param ttl how long the URL is valid
   */
  PresignedUpload presignUpload(String storageKey, String mimeType, Duration ttl);

  record PresignedUpload(String url, Instant expiresAt) {}
}
