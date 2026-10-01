package com.popelry.platform.payment.idempotency;

import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import java.util.Map;
import java.util.Optional;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

/**
 * Idempotency for money-touching endpoints.
 *
 * <p>Non-negotiable rule 3: <b>a retried request never double-charges.</b> Mobile clients retry on
 * flaky networks and after app kills. Without this, every retry is a real charge to a real card.
 *
 * <p>Semantics:
 *
 * <ul>
 *   <li>First call stores {@code IN_PROGRESS} and a payload fingerprint, then executes.
 *   <li>A retry with the same key and same fingerprint returns the stored result.
 *   <li>A retry with the same key but a <b>different</b> fingerprint is {@code 409
 *       DUPLICATE_REQUEST} — the caller is reusing a key for a different intent, which is a bug,
 *       not a retry.
 *   <li>A retry while the first is still {@code IN_PROGRESS} gets {@code 409
 *       CONCURRENT_MODIFICATION}.
 * </ul>
 *
 * <p>The fingerprint matters as much as the key. Without it, a client that reuses a key across two
 * genuinely different payments gets the first payment's result back and believes the second
 * succeeded.
 */
@Component
public class IdempotencyService {

  private static final long TTL_SECONDS = 86_400; // 24h. Longer than any provider's retry window.
  private static final String KEY_PREFIX = "idempotency:";

  private final StringRedisTemplate redis;

  public IdempotencyService(StringRedisTemplate redis) {
    this.redis = redis;
  }

  public String begin(String idempotencyKey, String operation, String payloadFingerprint) {
    if (idempotencyKey == null || idempotencyKey.isBlank()) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR, "Idempotency-Key header is required for this operation");
    }

    String redisKey = KEY_PREFIX + operation + ":" + idempotencyKey;
    String record = operation + "|" + payloadFingerprint + "|IN_PROGRESS";

    Boolean inserted =
        redis
            .opsForValue()
            .setIfAbsent(redisKey, record, java.time.Duration.ofSeconds(TTL_SECONDS));

    if (Boolean.TRUE.equals(inserted)) {
      return null; // Proceed. We own this execution.
    }

    String existing = redis.opsForValue().get(redisKey);
    if (existing == null) {
      // Expired between the failed setIfAbsent and this read. Treat as fresh.
      redis.opsForValue().set(redisKey, record, java.time.Duration.ofSeconds(TTL_SECONDS));
      return null;
    }

    String[] parts = existing.split("\\|", 3);
    String existingOperation = parts.length > 0 ? parts[0] : "";
    String existingFingerprint = parts.length > 1 ? parts[1] : "";
    String state = parts.length > 2 ? parts[2] : "";

    if (!existingFingerprint.equals(payloadFingerprint)) {
      throw new BusinessRuleException(
          ErrorCode.DUPLICATE_REQUEST,
          "Idempotency key was already used for a different request payload",
          Map.of("idempotency_key", idempotencyKey, "operation", existingOperation));
    }

    if ("IN_PROGRESS".equals(state)) {
      throw new BusinessRuleException(
          ErrorCode.CONCURRENT_MODIFICATION,
          "A request with this idempotency key is already in progress",
          Map.of("idempotency_key", idempotencyKey));
    }

    throw new IdempotentReplayException(existing, idempotencyKey);
  }

  /** Records the successful result so retries replay it verbatim. */
  public void complete(
      String idempotencyKey, String operation, String payloadFingerprint, String responseJson) {
    String redisKey = KEY_PREFIX + operation + ":" + idempotencyKey;
    redis
        .opsForValue()
        .set(
            redisKey,
            operation + "|" + payloadFingerprint + "|COMPLETED|" + responseJson,
            java.time.Duration.ofSeconds(TTL_SECONDS));
  }

  /** Releases the key when execution failed, so the client may legitimately retry. */
  public void abandon(String idempotencyKey, String operation) {
    redis.delete(KEY_PREFIX + operation + ":" + idempotencyKey);
  }

  public Optional<String> find(String idempotencyKey, String operation) {
    return Optional.ofNullable(
        redis.opsForValue().get(KEY_PREFIX + operation + ":" + idempotencyKey));
  }

  /** Signals a replay. The filter catches this and returns the stored response with HTTP 200. */
  public static class IdempotentReplayException extends RuntimeException {
    private final String storedRecord;
    private final String idempotencyKey;

    public IdempotentReplayException(String storedRecord, String idempotencyKey) {
      super("Idempotent replay for key " + idempotencyKey);
      this.storedRecord = storedRecord;
      this.idempotencyKey = idempotencyKey;
    }

    public String storedResponse() {
      String[] parts = storedRecord.split("\\|", 4);
      return parts.length > 3 ? parts[3] : null;
    }

    public String getIdempotencyKey() {
      return idempotencyKey;
    }
  }
}
