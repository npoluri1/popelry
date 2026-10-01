package com.popelry.platform.auth;

import java.time.Duration;
import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Token verification and signing settings.
 *
 * <p>Replaces the {@code spring.security.oauth2.resourceserver.jwt} block that pointed {@code
 * jwk-set-uri} at {@code http://localhost:8080/.well-known/jwks.json} — this service's own address,
 * at which no endpoint existed. The practical result was not "auth is broken in production" but
 * "auth has never worked": the resource server could not build a decoder, so the application
 * context could not start. The block is deliberately gone rather than corrected, because
 * configuring a resource server to fetch its own keys over HTTP is the shape of the bug. The public
 * key is an in-process object here; nothing is dialled.
 */
@ConfigurationProperties(prefix = "popelry.auth")
public class AuthProperties {

  /** Must match the {@code iss} claim. Also the value clients are told to expect. */
  private String issuer = "https://api.popelry.com";

  /**
   * Audiences this service will accept. A token minted for one audience must not silently work at
   * another — that is how a service-to-service token ends up accepted as a customer session.
   */
  private String audience = "popelry-api";

  private String internalAudience = "popelry-internal";

  /**
   * Tolerance for clock drift between issuer and verifier. 60s is generous for a fleet whose
   * members sync from the same NTP source, and narrow enough that an expired token is still
   * rejected.
   */
  private Duration clockSkew = Duration.ofSeconds(60);

  /** Access-token lifetime. Short by design: revocation happens through the refresh family. */
  private Duration accessTokenTtl = Duration.ofMinutes(15);

  /** Refresh-token lifetime. Rotated on every use; reuse revokes the whole family. */
  private Duration refreshTokenTtl = Duration.ofDays(30);

  /**
   * How long the intermediate token issued when a password is correct but MFA is still outstanding
   * remains usable. Long enough to reach for a phone, short enough that a stolen one is worthless.
   */
  private Duration mfaTokenTtl = Duration.ofMinutes(5);

  /**
   * Audience of the intermediate MFA token. Distinct from {@link #audience} on purpose, so a
   * half-authenticated token can never be presented as a session token even if a filter is
   * misconfigured.
   */
  private String mfaAudience = "popelry-mfa";

  /** Consecutive failures before an account is temporarily locked. */
  private int maxLoginFailures = 5;

  private Duration lockoutDuration = Duration.ofMinutes(15);

  private final Key key = new Key();

  private final Dev dev = new Dev();

  private final Password password = new Password();

  private final Otp otp = new Otp();

  private final Mfa mfa = new Mfa();

  private final WebAuthn webauthn = new WebAuthn();

  private final Social social = new Social();

  public String getIssuer() {
    return issuer;
  }

  public void setIssuer(String issuer) {
    this.issuer = issuer;
  }

  public String getAudience() {
    return audience;
  }

  public void setAudience(String audience) {
    this.audience = audience;
  }

  public String getInternalAudience() {
    return internalAudience;
  }

  public void setInternalAudience(String internalAudience) {
    this.internalAudience = internalAudience;
  }

  public Duration getClockSkew() {
    return clockSkew;
  }

  public void setClockSkew(Duration clockSkew) {
    this.clockSkew = clockSkew;
  }

  public Key getKey() {
    return key;
  }

  public Dev getDev() {
    return dev;
  }

  public Duration getAccessTokenTtl() {
    return accessTokenTtl;
  }

  public void setAccessTokenTtl(Duration accessTokenTtl) {
    this.accessTokenTtl = accessTokenTtl;
  }

  public Duration getRefreshTokenTtl() {
    return refreshTokenTtl;
  }

  public void setRefreshTokenTtl(Duration refreshTokenTtl) {
    this.refreshTokenTtl = refreshTokenTtl;
  }

  public Duration getMfaTokenTtl() {
    return mfaTokenTtl;
  }

  public void setMfaTokenTtl(Duration mfaTokenTtl) {
    this.mfaTokenTtl = mfaTokenTtl;
  }

  public String getMfaAudience() {
    return mfaAudience;
  }

  public void setMfaAudience(String mfaAudience) {
    this.mfaAudience = mfaAudience;
  }

  public int getMaxLoginFailures() {
    return maxLoginFailures;
  }

  public void setMaxLoginFailures(int maxLoginFailures) {
    this.maxLoginFailures = maxLoginFailures;
  }

  public Duration getLockoutDuration() {
    return lockoutDuration;
  }

  public void setLockoutDuration(Duration lockoutDuration) {
    this.lockoutDuration = lockoutDuration;
  }

  public Password getPassword() {
    return password;
  }

  public Otp getOtp() {
    return otp;
  }

  public Mfa getMfa() {
    return mfa;
  }

  public WebAuthn getWebauthn() {
    return webauthn;
  }

  public Social getSocial() {
    return social;
  }

  /** The RSA key that signs and verifies our own tokens. */
  public static class Key {

    /**
     * JWK {@code kid}. Published in the JWK set so a verifier can pick the right key without trying
     * all of them, and required again at rotation time: the old key stays published until every
     * token signed with it has expired.
     */
    private String id = "dev-1";

    /**
     * PKCS#8 PEM, literal or base64-encoded. Supplied from Secrets Manager in every deployed
     * environment. Empty means "generate a throwaway key", which is a local-development convenience
     * and an outage anywhere else — see {@link #failOnEphemeral}.
     */
    private String privateKeyPem = "";

    /**
     * Path to a mounted PKCS#8 PEM file. Preferred over the inline value in ECS, where a
     * multi-kilobyte key in an environment variable is both harder to rotate and more likely to be
     * echoed into a crash dump.
     */
    private String privateKeyFile = "";

    /**
     * Refuse to start when the signing key had to be generated at runtime.
     *
     * <p>This is the difference between an ephemeral key being a local convenience and being a
     * latent outage. A generated key is different in every task, so a token minted by one ECS task
     * fails verification on the next one, with a signature error that reads like tampering. That is
     * a hard startup failure, not a warning.
     */
    private boolean failOnEphemeral = false;

    public String getId() {
      return id;
    }

    public void setId(String id) {
      this.id = id;
    }

    public String getPrivateKeyPem() {
      return privateKeyPem;
    }

    public void setPrivateKeyPem(String privateKeyPem) {
      this.privateKeyPem = privateKeyPem;
    }

    public String getPrivateKeyFile() {
      return privateKeyFile;
    }

    public void setPrivateKeyFile(String privateKeyFile) {
      this.privateKeyFile = privateKeyFile;
    }

    public boolean isFailOnEphemeral() {
      return failOnEphemeral;
    }

    public void setFailOnEphemeral(boolean failOnEphemeral) {
      this.failOnEphemeral = failOnEphemeral;
    }
  }

  /**
   * A local-only token mint, so a developer can obtain a bearer token without an identity provider
   * existing yet.
   *
   * <p>Stage 1 replaces this. It exists because "no way to get a token" makes every authenticated
   * endpoint untestable, and an untestable auth path is where the next defect hides.
   */
  public static class Dev {

    private boolean tokenEndpointEnabled = false;

    /**
     * Shared secret the caller must present. The endpoint is not enabled without one, so the
     * configuration cannot be a bare boolean that someone flips in a deployed environment.
     */
    private String tokenSecret = "";

    public boolean isTokenEndpointEnabled() {
      return tokenEndpointEnabled;
    }

    public void setTokenEndpointEnabled(boolean tokenEndpointEnabled) {
      this.tokenEndpointEnabled = tokenEndpointEnabled;
    }

    public String getTokenSecret() {
      return tokenSecret;
    }

    public void setTokenSecret(String tokenSecret) {
      this.tokenSecret = tokenSecret;
    }
  }

  /**
   * Password policy.
   *
   * <p>A length floor and a breach-list check are worth more than character-class rules, which
   * mostly push people towards {@code Password1!}. The strength is configurable because a higher
   * BCrypt cost is a deliberate availability trade-off, not a constant.
   */
  public static class Password {

    private int bcryptStrength = 12;
    private int minLength = 10;
    private int maxLength = 200;

    public int getBcryptStrength() {
      return bcryptStrength;
    }

    public void setBcryptStrength(int bcryptStrength) {
      this.bcryptStrength = bcryptStrength;
    }

    public int getMinLength() {
      return minLength;
    }

    public void setMinLength(int minLength) {
      this.minLength = minLength;
    }

    public int getMaxLength() {
      return maxLength;
    }

    public void setMaxLength(int maxLength) {
      this.maxLength = maxLength;
    }
  }

  /**
   * One-time passwords.
   *
   * <p>{@code pepper} keys the HMAC that protects a stored code. Codes are six digits, so a plain
   * SHA-256 of one is brute-forced in a millisecond; a server-side pepper is what makes a leaked
   * {@code otp_challenges} row useless. Blank means an ephemeral per-process pepper, which is a
   * local convenience and a deployment error — hence {@code fail-on-missing-pepper}.
   */
  public static class Otp {

    private String pepper = "";
    private int length = 6;
    private Duration ttl = Duration.ofMinutes(5);
    private Duration resendAfter = Duration.ofSeconds(60);
    private int maxAttempts = 5;
    private int hourlyRequestLimit = 5;
    private boolean failOnMissingPepper = false;

    public String getPepper() {
      return pepper;
    }

    public void setPepper(String pepper) {
      this.pepper = pepper;
    }

    public int getLength() {
      return length;
    }

    public void setLength(int length) {
      this.length = length;
    }

    public Duration getTtl() {
      return ttl;
    }

    public void setTtl(Duration ttl) {
      this.ttl = ttl;
    }

    public Duration getResendAfter() {
      return resendAfter;
    }

    public void setResendAfter(Duration resendAfter) {
      this.resendAfter = resendAfter;
    }

    public int getMaxAttempts() {
      return maxAttempts;
    }

    public void setMaxAttempts(int maxAttempts) {
      this.maxAttempts = maxAttempts;
    }

    public int getHourlyRequestLimit() {
      return hourlyRequestLimit;
    }

    public void setHourlyRequestLimit(int hourlyRequestLimit) {
      this.hourlyRequestLimit = hourlyRequestLimit;
    }

    public boolean isFailOnMissingPepper() {
      return failOnMissingPepper;
    }

    public void setFailOnMissingPepper(boolean failOnMissingPepper) {
      this.failOnMissingPepper = failOnMissingPepper;
    }
  }

  /**
   * MFA settings.
   *
   * <p>{@code secretKey} is a base64 AES-256 key that encrypts stored TOTP shared secrets. Same
   * ephemeral-versus-deployed reasoning as the OTP pepper.
   */
  public static class Mfa {

    /** Shown by the authenticator app next to the code. Not a secret. */
    private String issuer = "popelry";

    /** AES-256 key, base64. Blank means generate an ephemeral key. */
    private String secretKey = "";

    private int totpDigits = 6;
    private int totpPeriodSeconds = 30;
    private Duration enrollmentTtl = Duration.ofMinutes(10);

    /**
     * Roles for which MFA is mandatory. API_SPEC §1: EXPERT, ADMIN, SUPER_ADMIN, COMPLIANCE. Login
     * for one of these without MFA enrolled does not hand out a usable session.
     */
    private List<String> mandatoryRoles = List.of("EXPERT", "ADMIN", "SUPER_ADMIN", "COMPLIANCE");

    private boolean failOnMissingSecretKey = false;

    public String getIssuer() {
      return issuer;
    }

    public void setIssuer(String issuer) {
      this.issuer = issuer;
    }

    public String getSecretKey() {
      return secretKey;
    }

    public void setSecretKey(String secretKey) {
      this.secretKey = secretKey;
    }

    public int getTotpDigits() {
      return totpDigits;
    }

    public void setTotpDigits(int totpDigits) {
      this.totpDigits = totpDigits;
    }

    public int getTotpPeriodSeconds() {
      return totpPeriodSeconds;
    }

    public void setTotpPeriodSeconds(int totpPeriodSeconds) {
      this.totpPeriodSeconds = totpPeriodSeconds;
    }

    public Duration getEnrollmentTtl() {
      return enrollmentTtl;
    }

    public void setEnrollmentTtl(Duration enrollmentTtl) {
      this.enrollmentTtl = enrollmentTtl;
    }

    public List<String> getMandatoryRoles() {
      return mandatoryRoles;
    }

    public void setMandatoryRoles(List<String> mandatoryRoles) {
      this.mandatoryRoles = mandatoryRoles;
    }

    public boolean isFailOnMissingSecretKey() {
      return failOnMissingSecretKey;
    }

    public void setFailOnMissingSecretKey(boolean failOnMissingSecretKey) {
      this.failOnMissingSecretKey = failOnMissingSecretKey;
    }
  }

  /**
   * Social sign-in audiences.
   *
   * <p>An id_token is only accepted when its {@code aud} claim names one of these client ids.
   * Without that check a token minted for any other application using the same provider — and there
   * are thousands — would be accepted as proof of this user's identity. An empty list means the
   * provider is not configured and sign-in through it is refused rather than waved through.
   */
  public static class Social {

    private List<String> googleAudiences = List.of();
    private List<String> appleAudiences = List.of();

    public List<String> getGoogleAudiences() {
      return googleAudiences;
    }

    public void setGoogleAudiences(List<String> googleAudiences) {
      this.googleAudiences = googleAudiences;
    }

    public List<String> getAppleAudiences() {
      return appleAudiences;
    }

    public void setAppleAudiences(List<String> appleAudiences) {
      this.appleAudiences = appleAudiences;
    }
  }

  /**
   * WebAuthn relying-party identity.
   *
   * <p>{@code rpId} must be the registrable domain the credential is bound to — a mismatch here is
   * rejected by the browser, and changing it later invalidates every existing passkey. {@code
   * origins} is the allow-list checked against {@code clientDataJSON.origin}.
   */
  public static class WebAuthn {

    private String rpId = "localhost";
    private String rpName = "popelry";
    private List<String> origins = List.of("http://localhost:3000");

    /**
     * False in every deployed environment. Attestation proves which authenticator was used, which
     * matters for a regulated role, but rejecting unknown authenticators locks out most passkey
     * users.
     */
    private boolean allowUntrustedAttestation = true;

    public String getRpId() {
      return rpId;
    }

    public void setRpId(String rpId) {
      this.rpId = rpId;
    }

    public String getRpName() {
      return rpName;
    }

    public void setRpName(String rpName) {
      this.rpName = rpName;
    }

    public List<String> getOrigins() {
      return origins;
    }

    public void setOrigins(List<String> origins) {
      this.origins = origins;
    }

    public boolean isAllowUntrustedAttestation() {
      return allowUntrustedAttestation;
    }

    public void setAllowUntrustedAttestation(boolean allowUntrustedAttestation) {
      this.allowUntrustedAttestation = allowUntrustedAttestation;
    }
  }
}
