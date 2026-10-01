package com.popelry.platform.auth.service;

import com.popelry.platform.auth.AuthProperties;
import com.popelry.platform.auth.TokenCodec;
import com.popelry.platform.auth.repository.ChallengeRepository;
import com.popelry.platform.auth.repository.SessionRepository;
import com.popelry.platform.auth.repository.UserRepository;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * One-time password login and phone verification.
 *
 * <p>The code is six digits, so its security rests on three things, all enforced here: it is short
 * lived, it is attempt limited, and what is stored is an HMAC keyed by a pepper that never lives in
 * the database. An unkeyed hash of a six-digit code is reversible in a millisecond by anyone with
 * read access to the table.
 */
@Service
public class OtpService {

  private static final Logger log = LoggerFactory.getLogger(OtpService.class);
  private static final SecureRandom RANDOM = new SecureRandom();

  private final ChallengeRepository challenges;
  private final UserRepository users;
  private final SessionRepository sessions;
  private final SessionIssuer issuer;
  private final AuthBookkeeping bookkeeping;
  private final OtpSender sender;
  private final AuthProperties properties;
  private final byte[] pepper;

  public OtpService(
      ChallengeRepository challenges,
      UserRepository users,
      SessionRepository sessions,
      SessionIssuer issuer,
      AuthBookkeeping bookkeeping,
      OtpSender sender,
      AuthProperties properties) {
    this.challenges = challenges;
    this.users = users;
    this.sessions = sessions;
    this.issuer = issuer;
    this.bookkeeping = bookkeeping;
    this.sender = sender;
    this.properties = properties;
    this.pepper = resolvePepper(properties.getOtp());
  }

  @Transactional
  public OtpRequestResult request(
      String countryCode, String phone, String purpose, String ipAddress) {
    users
        .countryConfig(countryCode)
        .filter(UserRepository.CountryConfig::active)
        .orElseThrow(
            () ->
                new BusinessRuleException(
                    ErrorCode.UNSUPPORTED_COUNTRY, "This country is not enabled yet"));

    Instant now = Instant.now();
    AuthProperties.Otp config = properties.getOtp();

    int recent =
        challenges.countOtpRequestsSince(countryCode, phone, now.minus(Duration.ofHours(1)));
    if (recent >= config.getHourlyRequestLimit()) {
      throw new BusinessRuleException(
          ErrorCode.RATE_LIMITED,
          "Too many codes requested for this number. Try again later.",
          Map.of("retry_after_seconds", 3600));
    }

    // The created_at of an active challenge is recoverable from its expiry, since the TTL is fixed.
    challenges
        .latestActiveOtp(countryCode, phone, purpose)
        .ifPresent(
            existing -> {
              Instant createdAt = existing.expiresAt().minus(config.getTtl());
              Instant nextAllowed = createdAt.plus(config.getResendAfter());
              if (now.isBefore(nextAllowed)) {
                throw new BusinessRuleException(
                    ErrorCode.RATE_LIMITED,
                    "A code was just sent. Please wait before requesting another.",
                    Map.of(
                        "retry_after_seconds", Duration.between(now, nextAllowed).toSeconds() + 1));
              }
            });

    // Supersede the previous challenge so only the newest code can ever succeed.
    challenges.invalidateActiveOtps(countryCode, phone, purpose);

    String code = generateCode(config.getLength());
    Instant expiresAt = now.plus(config.getTtl());

    challenges.insertOtp(
        countryCode,
        phone,
        purpose,
        hash(countryCode, phone, purpose, code),
        expiresAt,
        config.getMaxAttempts(),
        ipAddress);

    sender.send(countryCode, phone, purpose, code);

    return new OtpRequestResult(expiresAt, config.getResendAfter());
  }

  @Transactional
  public SessionIssuer.IssuedSession verify(
      String countryCode,
      String phone,
      String purpose,
      String code,
      String userAgent,
      String ipAddress) {
    ChallengeRepository.OtpRow challenge =
        challenges
            .latestActiveOtp(countryCode, phone, purpose)
            .orElseThrow(
                () ->
                    new BusinessRuleException(
                        ErrorCode.UNAUTHENTICATED, "That code is invalid or has expired"));

    if (challenge.attempts() >= challenge.maxAttempts()) {
      bookkeeping.consumeOtp(challenge.id());
      throw new BusinessRuleException(
          ErrorCode.RATE_LIMITED, "Too many incorrect attempts. Request a new code.");
    }

    String expected = hash(countryCode, phone, purpose, code == null ? "" : code);
    if (!TokenCodec.constantTimeEquals(expected, challenge.codeHash())) {
      // Through bookkeeping: a throw on this method's transaction would roll the attempt count
      // back, making the limit unenforceable and the six-digit code fully searchable.
      int attempts = bookkeeping.incrementOtpAttempts(challenge.id());
      if (attempts >= challenge.maxAttempts()) {
        bookkeeping.consumeOtp(challenge.id());
      }
      throw new BusinessRuleException(
          ErrorCode.UNAUTHENTICATED, "That code is invalid or has expired");
    }

    // Single use. Consuming before the account lookup means a code cannot be replayed even if the
    // lookup fails for an unrelated reason.
    challenges.consumeOtp(challenge.id());

    UserRepository.Account account =
        users
            .findByPhone(countryCode, phone)
            .orElseThrow(
                () ->
                    new BusinessRuleException(
                        ErrorCode.UNAUTHENTICATED, "No account is registered for this number"));

    if (!account.isActive() && "LOGIN".equals(purpose)) {
      throw new BusinessRuleException(ErrorCode.FORBIDDEN, "This account is not active");
    }

    users.markPhoneVerified(account.id());
    users.recordSuccessfulLogin(account.id());
    sessions.recordLoginAttempt(
        TokenCodec.sha256Hex(phone + "|" + countryCode), countryCode, true, "OTP", ipAddress);

    UserRepository.Account refreshed = users.findById(account.id()).orElse(account);
    return issuer.open(refreshed, userAgent, ipAddress);
  }

  private String generateCode(int length) {
    StringBuilder code = new StringBuilder(length);
    for (int i = 0; i < length; i++) {
      code.append(RANDOM.nextInt(10));
    }
    return code.toString();
  }

  private String hash(String countryCode, String phone, String purpose, String code) {
    return TokenCodec.hmacSha256Hex(pepper, countryCode + "|" + phone + "|" + purpose + "|" + code);
  }

  private static byte[] resolvePepper(AuthProperties.Otp config) {
    String configured = config.getPepper();
    if (configured != null && !configured.isBlank()) {
      return configured.getBytes(StandardCharsets.UTF_8);
    }
    if (config.isFailOnMissingPepper()) {
      throw new IllegalStateException(
          "popelry.auth.otp.pepper is required and popelry.auth.otp.fail-on-missing-pepper is set. "
              + "Without it a stored OTP hash can be brute-forced.");
    }
    log.warn(
        "No popelry.auth.otp.pepper configured; generated an ephemeral pepper. OTP challenges "
            + "issued before a restart cannot be verified after it. This is expected locally and "
            + "is an outage anywhere else.");
    return TokenCodec.randomToken().getBytes(StandardCharsets.UTF_8);
  }

  public record OtpRequestResult(Instant expiresAt, Duration resendAfter) {}
}
