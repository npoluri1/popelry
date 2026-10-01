package com.popelry.platform.auth.service;

import com.popelry.platform.auth.AuthProperties;
import com.popelry.platform.auth.SecretCipher;
import com.popelry.platform.auth.TokenService;
import com.popelry.platform.auth.repository.ChallengeRepository;
import com.popelry.platform.auth.repository.SessionRepository;
import com.popelry.platform.auth.repository.UserRepository;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import java.time.Instant;
import java.util.UUID;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * TOTP second factor.
 *
 * <p>The shared secret is encrypted at rest rather than hashed, because verifying a code requires
 * the original. That makes the encryption key the thing worth protecting: it comes from Secrets
 * Manager, and a stolen database without it is a list of ciphertexts.
 */
@Service
public class MfaService {

  private final ChallengeRepository challenges;
  private final UserRepository users;
  private final SessionRepository sessions;
  private final SessionIssuer issuer;
  private final TokenService tokens;
  private final AuthBookkeeping bookkeeping;
  private final SecretCipher cipher;
  private final AuthProperties properties;

  public MfaService(
      ChallengeRepository challenges,
      UserRepository users,
      SessionRepository sessions,
      SessionIssuer issuer,
      TokenService tokens,
      AuthBookkeeping bookkeeping,
      SecretCipher cipher,
      AuthProperties properties) {
    this.challenges = challenges;
    this.users = users;
    this.sessions = sessions;
    this.issuer = issuer;
    this.tokens = tokens;
    this.bookkeeping = bookkeeping;
    this.cipher = cipher;
    this.properties = properties;
  }

  /**
   * Creates a new secret and stores it unconfirmed.
   *
   * <p>Called again it replaces the secret, so an aborted enrolment cannot leave a half-configured
   * authenticator that still works.
   */
  @Transactional
  public TotpEnrollment beginEnrollment(UUID userId) {
    UserRepository.Account account = requireAccount(userId);
    AuthProperties.Mfa config = properties.getMfa();

    String secret = TotpGenerator.generateSecret();
    challenges.upsertTotp(userId, cipher.encrypt(secret));

    String label = account.email() != null ? account.email() : account.phone();
    String uri =
        "otpauth://totp/"
            + urlEncode(config.getIssuer() + ":" + label)
            + "?secret="
            + secret
            + "&issuer="
            + urlEncode(config.getIssuer())
            + "&algorithm=SHA1&digits="
            + config.getTotpDigits()
            + "&period="
            + config.getTotpPeriodSeconds();

    return new TotpEnrollment(secret, uri, config.getTotpDigits(), config.getTotpPeriodSeconds());
  }

  /** Confirms enrolment: the first valid code proves the authenticator holds the secret. */
  @Transactional
  public void confirmEnrollment(UUID userId, String code) {
    ChallengeRepository.TotpRow row = requireTotp(userId);
    byte[] secret = TotpGenerator.base32Decode(cipher.decrypt(row.secretEncrypted()));

    long step = matchingStep(secret, code);
    if (step < 0) {
      throw new BusinessRuleException(
          ErrorCode.UNAUTHENTICATED, "That code did not match. Check your authenticator app.");
    }

    challenges.confirmTotp(userId);
    challenges.updateTotpStep(userId, step);
    users.setMfaEnabled(userId, true, "TOTP");
  }

  /** Completes a login that stopped at MFA_REQUIRED. */
  @Transactional
  public SessionIssuer.IssuedSession verifyStepUp(
      String mfaToken, String code, String userAgent, String ipAddress) {
    UUID userId = subjectOf(mfaToken);

    UserRepository.Account account = requireAccount(userId);
    ChallengeRepository.TotpRow row = requireTotp(userId);
    if (!row.confirmed()) {
      throw new BusinessRuleException(
          ErrorCode.MFA_REQUIRED, "Multi-factor authentication is not set up for this account");
    }

    byte[] secret = TotpGenerator.base32Decode(cipher.decrypt(row.secretEncrypted()));
    long step = matchingStep(secret, code);

    if (step < 0) {
      // Bookkeeping, not sessions: the throw below would roll this write back on the surrounding
      // transaction, and failed second-factor attempts are exactly the ones worth counting.
      bookkeeping.recordLoginAttempt(
          com.popelry.platform.auth.TokenCodec.sha256Hex(userId.toString()),
          account.countryCode(),
          false,
          "MFA_BAD_CODE",
          ipAddress);
      throw new BusinessRuleException(
          ErrorCode.UNAUTHENTICATED, "That code is invalid or has expired");
    }

    // A code is single use even inside its own 30-second window. Without this, a code observed over
    // a shoulder works a second time.
    if (row.lastUsedStep() != null && step <= row.lastUsedStep()) {
      throw new BusinessRuleException(
          ErrorCode.UNAUTHENTICATED, "That code has already been used. Wait for the next one.");
    }

    challenges.updateTotpStep(userId, step);
    users.recordSuccessfulLogin(userId);
    sessions.recordLoginAttempt(
        com.popelry.platform.auth.TokenCodec.sha256Hex(userId.toString()),
        account.countryCode(),
        true,
        "MFA_TOTP",
        ipAddress);

    return issuer.open(account, userAgent, ipAddress);
  }

  /** Whether this account has a confirmed TOTP credential. */
  public boolean hasConfirmedTotp(UUID userId) {
    return challenges.findTotp(userId).map(ChallengeRepository.TotpRow::confirmed).orElse(false);
  }

  private long matchingStep(byte[] secret, String code) {
    AuthProperties.Mfa config = properties.getMfa();
    return TotpGenerator.matchingStep(
        secret, code, Instant.now(), config.getTotpPeriodSeconds(), config.getTotpDigits(), 1);
  }

  private UUID subjectOf(String mfaToken) {
    try {
      return tokens.verifyMfaToken(mfaToken);
    } catch (JwtException e) {
      throw new BusinessRuleException(
          ErrorCode.MFA_REQUIRED, "The MFA challenge has expired. Please sign in again.");
    }
  }

  private UserRepository.Account requireAccount(UUID userId) {
    return users
        .findById(userId)
        .orElseThrow(() -> new BusinessRuleException(ErrorCode.NOT_FOUND, "No such account"));
  }

  private ChallengeRepository.TotpRow requireTotp(UUID userId) {
    return challenges
        .findTotp(userId)
        .orElseThrow(
            () ->
                new BusinessRuleException(
                    ErrorCode.MFA_REQUIRED, "No authenticator is enrolled for this account"));
  }

  private static String urlEncode(String value) {
    return java.net.URLEncoder.encode(value, java.nio.charset.StandardCharsets.UTF_8)
        .replace("+", "%20");
  }

  /** Shown once. The secret is not readable again through the API. */
  public record TotpEnrollment(String secret, String otpauthUri, int digits, int periodSeconds) {}
}
