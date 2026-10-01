package com.popelry.platform.attachments.config;

import java.time.Duration;
import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Attachment rules — Stage 6, item B2.
 *
 * <p>Uploads are presigned, so the client talks to object storage directly and the backend never
 * proxies bytes. Everything that constrains an upload therefore has to be decided here and encoded
 * in the signature: the key prefix, the content type, the size ceiling and the URL's lifetime. A
 * blank {@code bucket} means object storage is not configured and the presign endpoint refuses — it
 * does not silently fall back to something with weaker guarantees.
 */
@ConfigurationProperties(prefix = "popelry.attachments")
public class AttachmentProperties {

  /** Private bucket that holds conversation attachments. Blank disables the feature. */
  private String bucket = "";

  /** Region for the presigner. Read from the standard AWS env when blank. */
  private String region = "ap-south-1";

  /** Optional endpoint override, e.g. LocalStack at {@code http://localhost:4566}. */
  private String endpoint = "";

  /** Explicit static credentials. When blank the default chain is used. */
  private String accessKey = "";

  private String secretKey = "";

  /** How long a presigned upload URL is valid. Short by design. */
  private Duration uploadTtl = Duration.ofMinutes(15);

  /** Hard size ceiling, enforced before signing and again at moderation. */
  private long maxSizeBytes = 25L * 1024 * 1024;

  /** Content types a conversation may carry. Anything else is refused at presign time. */
  private List<String> allowedMimeTypes =
      List.of("image/png", "image/jpeg", "image/webp", "application/pdf");

  // ------------------------------------------------------------------ accessors

  public String getBucket() {
    return bucket;
  }

  public void setBucket(String bucket) {
    this.bucket = bucket;
  }

  public String getRegion() {
    return region;
  }

  public void setRegion(String region) {
    this.region = region;
  }

  public String getEndpoint() {
    return endpoint;
  }

  public void setEndpoint(String endpoint) {
    this.endpoint = endpoint;
  }

  public String getAccessKey() {
    return accessKey;
  }

  public void setAccessKey(String accessKey) {
    this.accessKey = accessKey;
  }

  public String getSecretKey() {
    return secretKey;
  }

  public void setSecretKey(String secretKey) {
    this.secretKey = secretKey;
  }

  public Duration getUploadTtl() {
    return uploadTtl;
  }

  public void setUploadTtl(Duration uploadTtl) {
    this.uploadTtl = uploadTtl;
  }

  public long getMaxSizeBytes() {
    return maxSizeBytes;
  }

  public void setMaxSizeBytes(long maxSizeBytes) {
    this.maxSizeBytes = maxSizeBytes;
  }

  public List<String> getAllowedMimeTypes() {
    return allowedMimeTypes;
  }

  public void setAllowedMimeTypes(List<String> allowedMimeTypes) {
    this.allowedMimeTypes = allowedMimeTypes;
  }

  public boolean isConfigured() {
    return bucket != null && !bucket.isBlank();
  }
}
