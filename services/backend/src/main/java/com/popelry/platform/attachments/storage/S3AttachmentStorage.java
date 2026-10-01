package com.popelry.platform.attachments.storage;

import com.popelry.platform.attachments.config.AttachmentProperties;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import java.net.URI;
import java.time.Duration;
import java.time.Instant;
import org.springframework.stereotype.Component;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Configuration;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;
import software.amazon.awssdk.services.s3.presigner.model.PresignedPutObjectRequest;
import software.amazon.awssdk.services.s3.presigner.model.PutObjectPresignRequest;

/**
 * S3 presigning — the production attachment store.
 *
 * <p>Signing is entirely local: the SDK computes the signature from the key, the content type and
 * the expiry. No network call happens here, which is why this can be exercised in tests without
 * reaching AWS, and why the presign endpoint stays fast.
 *
 * <p>The signer is built lazily and once. A blank bucket leaves {@link #configured()} false and the
 * presign path refuses, so an environment that never configured storage cannot hand out URLs that
 * point nowhere.
 */
@Component
public class S3AttachmentStorage implements AttachmentStorage {

  private final AttachmentProperties properties;
  private volatile S3Presigner presigner;

  public S3AttachmentStorage(AttachmentProperties properties) {
    this.properties = properties;
  }

  @Override
  public boolean configured() {
    return properties.isConfigured();
  }

  @Override
  public PresignedUpload presignUpload(String storageKey, String mimeType, Duration ttl) {
    if (!properties.isConfigured()) {
      throw new BusinessRuleException(
          ErrorCode.SERVICE_UNAVAILABLE, "Object storage is not configured on this environment");
    }
    PutObjectRequest put =
        PutObjectRequest.builder()
            .bucket(properties.getBucket())
            .key(storageKey)
            .contentType(mimeType)
            .build();
    PresignedPutObjectRequest signed =
        presigner()
            .presignPutObject(
                PutObjectPresignRequest.builder()
                    .signatureDuration(ttl)
                    .putObjectRequest(put)
                    .build());
    return new PresignedUpload(signed.url().toString(), Instant.now().plus(ttl));
  }

  private S3Presigner presigner() {
    S3Presigner current = presigner;
    if (current != null) {
      return current;
    }
    synchronized (this) {
      if (presigner == null) {
        S3Presigner.Builder builder =
            S3Presigner.builder().region(Region.of(properties.getRegion()));
        if (properties.getEndpoint() != null && !properties.getEndpoint().isBlank()) {
          builder
              .endpointOverride(URI.create(properties.getEndpoint()))
              .serviceConfiguration(S3Configuration.builder().pathStyleAccessEnabled(true).build());
        }
        if (properties.getAccessKey() != null && !properties.getAccessKey().isBlank()) {
          builder.credentialsProvider(
              StaticCredentialsProvider.create(
                  AwsBasicCredentials.create(
                      properties.getAccessKey(), properties.getSecretKey())));
        }
        presigner = builder.build();
      }
      return presigner;
    }
  }
}
