package com.popelry.platform.call.config;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Call settings, bound from {@code popelry.calls}.
 *
 * <p>The provider is configuration, not code: {@code dev} ships here so the signaling, token and
 * metering paths are exercisable with no vendor account, and a managed provider is selected by
 * setting this value and supplying its adapter bean. Selecting a provider is a vendor decision (DPA
 * and residency, tracked as {@code [EXTERNAL]}), which is exactly why it is not hard-coded.
 */
@ConfigurationProperties(prefix = "popelry.calls")
public class CallProperties {

  /** {@code dev} (local), or the name of a managed-provider adapter. */
  private String provider = "dev";

  /** Lifetime of a minted call token. Short by design: a token is a joiner's credential. */
  private Duration tokenTtl = Duration.ofMinutes(30);

  /** Bounds a single call's billable duration so a stuck session cannot bill unbounded time. */
  private Duration maxBillable = Duration.ofHours(8);

  /**
   * HMAC secret for the {@code dev} token provider. A blank value generates a per-process throwaway
   * and says so at startup — local-only, never a deployed default.
   */
  private String signingSecret = "";

  public String getProvider() {
    return provider;
  }

  public void setProvider(String provider) {
    this.provider = provider;
  }

  public Duration getTokenTtl() {
    return tokenTtl;
  }

  public void setTokenTtl(Duration tokenTtl) {
    this.tokenTtl = tokenTtl;
  }

  public Duration getMaxBillable() {
    return maxBillable;
  }

  public void setMaxBillable(Duration maxBillable) {
    this.maxBillable = maxBillable;
  }

  public String getSigningSecret() {
    return signingSecret;
  }

  public void setSigningSecret(String signingSecret) {
    this.signingSecret = signingSecret;
  }
}
