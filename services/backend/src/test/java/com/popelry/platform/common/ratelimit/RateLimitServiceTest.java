package com.popelry.platform.common.ratelimit;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import java.time.Duration;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.RedisConnectionFailureException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;

/**
 * Unit tests for the rate limiter.
 *
 * <p>Driven directly rather than over HTTP on purpose. The interesting behaviour is a function of
 * the counter — the Nth call, the TTL that was set on the first one, and what happens when Redis is
 * gone — and reproducing those over HTTP would need a real Redis, a carefully partitioned window
 * and a test that fails the day the suite runs at midnight. The HTTP wiring is covered by the
 * existing intake flow test, which exercises the controller path with the limits lifted.
 */
class RateLimitServiceTest {

  private StringRedisTemplate redis;
  private ValueOperations<String, String> values;
  private RateLimitProperties properties;
  private RateLimitService service;

  @BeforeEach
  void setUp() {
    redis = mock(StringRedisTemplate.class);
    values = mock(ValueOperations.class);
    given(redis.opsForValue()).willReturn(values);
    properties = new RateLimitProperties();
    service = new RateLimitService(redis, properties);
  }

  @Test
  @DisplayName("an anonymous caller is allowed up to the IP limit and refused on the next call")
  void anonymousLimitIsEnforced() {
    properties.setAnonymousIntakePerDay(2);
    given(values.increment("rl:intake:ip:203.0.113.7")).willReturn(1L, 2L, 3L);
    given(redis.getExpire(anyString())).willReturn(1000L);

    assertThatCode(() -> service.enforceIntake(null, "203.0.113.7")).doesNotThrowAnyException();
    assertThatCode(() -> service.enforceIntake(null, "203.0.113.7")).doesNotThrowAnyException();

    assertThatThrownBy(() -> service.enforceIntake(null, "203.0.113.7"))
        .isInstanceOfSatisfying(
            BusinessRuleException.class,
            ex -> {
              org.assertj.core.api.Assertions.assertThat(ex.getCode())
                  .isEqualTo(ErrorCode.RATE_LIMITED);
              // The wait is part of the contract, not something the client guesses from a header.
              org.assertj.core.api.Assertions.assertThat(ex.getDetails().get("retry_after_seconds"))
                  .isEqualTo(Duration.ofDays(1).toSeconds());
            });
  }

  @Test
  @DisplayName("an authenticated caller is bucketed by user id, not by the shared IP")
  void authenticatedCallersAreBucketedByUser() {
    properties.setAuthenticatedIntakePerDay(1);
    UUID user = UUID.randomUUID();
    given(values.increment("rl:intake:user:" + user)).willReturn(1L, 2L);

    assertThatCode(() -> service.enforceIntake(user, "203.0.113.7")).doesNotThrowAnyException();
    assertThatThrownBy(() -> service.enforceIntake(user, "203.0.113.7"))
        .isInstanceOf(BusinessRuleException.class);
  }

  @Test
  @DisplayName("the first increment sets the window's TTL")
  void firstIncrementSetsTtl() {
    properties.setAnonymousIntakePerDay(5);
    given(values.increment("rl:intake:ip:203.0.113.7")).willReturn(1L);

    service.enforceIntake(null, "203.0.113.7");

    verify(redis).expire("rl:intake:ip:203.0.113.7", Duration.ofDays(1));
  }

  @Test
  @DisplayName("a counter with no TTL is repaired rather than left to lock the caller out forever")
  void missingTtlIsRepaired() {
    properties.setAnonymousIntakePerDay(5);
    given(values.increment("rl:intake:ip:203.0.113.7")).willReturn(2L);
    // -1 is Redis' "key exists but has no expiry".
    given(redis.getExpire("rl:intake:ip:203.0.113.7")).willReturn(-1L);

    service.enforceIntake(null, "203.0.113.7");

    verify(redis).expire("rl:intake:ip:203.0.113.7", Duration.ofDays(1));
  }

  @Test
  @DisplayName("Redis being unreachable fails open, so a cache outage is not a total outage")
  void redisOutageFailsOpen() {
    properties.setAnonymousIntakePerDay(1);
    given(values.increment(anyString()))
        .willThrow(new RedisConnectionFailureException("connection refused"));

    assertThatCode(() -> service.enforceIntake(null, "203.0.113.7")).doesNotThrowAnyException();
  }

  @Test
  @DisplayName("a caller with no resolvable address is not bucketed against everyone else")
  void missingAddressIsNotEnforced() {
    properties.setAnonymousIntakePerDay(1);

    assertThatCode(() -> service.enforceIntake(null, null)).doesNotThrowAnyException();

    // The alternative — bucketing every address-less caller together — would make one caller's
    // abuse everyone's outage.
    verify(values, never()).increment(anyString());
  }

  @Test
  @DisplayName("booking uses its own bucket and window, so intake never consumes booking quota")
  void bookingHasItsOwnBucket() {
    properties.setBookingPerHour(1);
    UUID user = UUID.randomUUID();
    given(values.increment("rl:booking:user:" + user)).willReturn(1L, 2L);

    assertThatCode(() -> service.enforceBooking(user)).doesNotThrowAnyException();
    assertThatThrownBy(() -> service.enforceBooking(user))
        .isInstanceOf(BusinessRuleException.class);
    verify(redis).expire("rl:booking:user:" + user, Duration.ofHours(1));
  }
}
