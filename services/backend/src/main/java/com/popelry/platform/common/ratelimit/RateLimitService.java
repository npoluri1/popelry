package com.popelry.platform.common.ratelimit;

import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

/**
 * Fixed-window counters in Redis.
 *
 * <p>Three decisions here are load-bearing:
 *
 * <ul>
 *   <li><b>The counter lives in Redis, not in the process.</b> The backend runs more than one
 *       instance, and a per-process count divides the effective limit by the instance count while
 *       looking correct in a single-container test.
 *   <li><b>It fails open, loudly.</b> If Redis is unreachable the request is allowed and a warning
 *       is logged. A rate limiter that fails closed turns a cache outage into a total outage — a
 *       far worse failure than a few minutes of unmetered abuse. The warning is what turns "we fail
 *       open" from a silent decision into a visible one.
 *   <li><b>The window is fixed, not sliding.</b> A sliding window needs per-request state; this
 *       needs one integer key with a TTL, and the worst case (a caller landing a burst across a
 *       window boundary) is exactly double the limit — acceptable for abuse control.
 * </ul>
 *
 * <p>Keys are namespaced by purpose and by subject so one limiter can never be starved by another,
 * and the subject is coarse by design (an IP or a user id, never a session).
 */
@Service
public class RateLimitService {

  private static final Logger log = LoggerFactory.getLogger(RateLimitService.class);
  private static final String PREFIX = "rl:";

  private final StringRedisTemplate redis;
  private final RateLimitProperties properties;

  public RateLimitService(StringRedisTemplate redis, RateLimitProperties properties) {
    this.redis = redis;
    this.properties = properties;
  }

  // --------------------------------------------------------------- entry points

  /**
   * Enforces the intake limit for the caller.
   *
   * <p>Authenticated callers are limited by user id — an account is accountable and a shared IP is
   * not the account's fault. Anonymous callers are limited by IP, which is the only handle there is
   * and the reason the anonymous limit is low.
   */
  public void enforceIntake(UUID userId, String ipAddress) {
    if (userId != null) {
      require(
          "intake:user:" + userId,
          properties.getAuthenticatedIntakePerDay(),
          Duration.ofDays(1),
          "daily AI request limit reached for this account");
      return;
    }
    // No address to bucket on. Refusing here would break the flow for a caller we cannot identify
    // rather than limit abuse, so the request is allowed. The proxy in front of the service is what
    // guarantees an address in every deployed environment.
    if (ipAddress == null || ipAddress.isBlank()) {
      return;
    }
    require(
        "intake:ip:" + ipAddress,
        properties.getAnonymousIntakePerDay(),
        Duration.ofDays(1),
        "daily free AI request limit reached for this network");
  }

  /** Enforces the booking-creation limit for a user. */
  public void enforceBooking(UUID userId) {
    require(
        "booking:user:" + userId,
        properties.getBookingPerHour(),
        Duration.ofHours(1),
        "too many bookings created; try again later");
  }

  /** Enforces the chat-message limit for a user, across all their conversations. */
  public void enforceChatSend(UUID userId) {
    require(
        "chat:user:" + userId,
        properties.getChatMessagesPerMinute(),
        Duration.ofMinutes(1),
        "sending messages too quickly; slow down");
  }

  /**
   * Enforces the review limit for a user.
   *
   * <p>Reviews are the one client write that moves a public rating, so a scripted flood is the
   * cheapest way to attack an expert's reputation. The limit is hourly and per user, not per
   * expert, so an attacker cannot raise it by spreading across targets.
   */
  public void enforceReview(UUID userId) {
    require(
        "review:user:" + userId,
        properties.getReviewPerHour(),
        Duration.ofHours(1),
        "too many reviews submitted; try again later");
  }

  // ----------------------------------------------------------------- internals

  /**
   * Consumes one unit from {@code bucket} and throws when the limit is spent.
   *
   * <p>The error carries {@code retry_after_seconds} in its details so a client can wait rather
   * than guessing, and so the value is part of the contract rather than something a client infers
   * from a header it may not read.
   */
  private void require(String bucket, int limit, Duration window, String message) {
    if (limit <= 0) {
      // Zero means "disabled", not "refuse everything". A limit set to 0 in configuration to turn
      // the control off must not lock every caller out.
      return;
    }
    if (allow(bucket, limit, window)) {
      return;
    }
    throw new BusinessRuleException(
        ErrorCode.RATE_LIMITED,
        message,
        Map.of("retry_after_seconds", window.toSeconds(), "limit", limit));
  }

  /**
   * Increments the counter and reports whether the request is within the limit.
   *
   * <p>The TTL is set on the first increment, and repaired on later ones if it is missing. The
   * repair matters: {@code INCR} followed by {@code EXPIRE} is two round trips, and a crash between
   * them leaves a key with no TTL, which locks that subject out permanently rather than for a
   * window. Repairing instead of trusting means the failure mode is a bounded delay.
   */
  private boolean allow(String bucket, int limit, Duration window) {
    String key = PREFIX + bucket;
    try {
      Long count = redis.opsForValue().increment(key);
      if (count == null) {
        return true;
      }
      if (count == 1L) {
        redis.expire(key, window);
      } else {
        Long ttl = redis.getExpire(key);
        if (ttl != null && ttl < 0) {
          redis.expire(key, window);
        }
      }
      return count <= limit;
    } catch (RuntimeException redisUnavailable) {
      log.warn(
          "rate limit check failed open for {} — Redis unreachable: {}",
          bucket,
          redisUnavailable.getMessage());
      return true;
    }
  }
}
