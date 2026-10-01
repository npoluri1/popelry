package com.popelry.platform.ai;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * How the backend reaches the AI platform.
 *
 * <p>Read from configuration rather than hard-coded, because in a deployment these resolve from the
 * task definition and point at a service address rather than localhost. A hard-coded URL here is
 * the difference between a local demo and an outage.
 */
@ConfigurationProperties(prefix = "popelry.ai-platform")
public class AiPlatformProperties {

  /** Base URL of the FastAPI service. */
  private String baseUrl = "http://localhost:8000";

  /**
   * Shared secret sent as {@code X-Internal-Call}.
   *
   * <p>Not authentication, and not treated as such: the real boundary is the network, and this
   * narrows an already-restricted path. It is the same allow-list convention as {@code
   * /internal/catalog/keys}, so the AI platform has one way to identify a trusted caller rather
   * than two.
   */
  private String internalKey = "";

  /**
   * How long to wait for a classification.
   *
   * <p>Thirty seconds: a model call plus retries. Deliberately shorter than a customer's patience
   * but long enough for one retry, because failing fast on a transient provider error produces
   * exactly the failure the retry policy inside the AI platform exists to absorb.
   */
  private int timeoutSeconds = 30;

  public String getBaseUrl() {
    return baseUrl;
  }

  public void setBaseUrl(String baseUrl) {
    this.baseUrl = baseUrl;
  }

  public String getInternalKey() {
    return internalKey;
  }

  public void setInternalKey(String internalKey) {
    this.internalKey = internalKey;
  }

  public int getTimeoutSeconds() {
    return timeoutSeconds;
  }

  public void setTimeoutSeconds(int timeoutSeconds) {
    this.timeoutSeconds = timeoutSeconds;
  }
}
