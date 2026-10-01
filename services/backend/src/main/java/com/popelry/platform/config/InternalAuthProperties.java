package com.popelry.platform.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Service-to-service authentication for {@code /internal/**}.
 *
 * <p>{@code /internal/**} was permitted at the security filter chain with the network as its only
 * boundary, and the catalog controller did its own allow-list check. Both are identifiers, not
 * authentication: the header value was the literal string {@code ai-platform}, which anyone who can
 * open a socket also knows. This puts a real shared secret in front of the whole surface.
 *
 * <p><b>Blank means refuse every internal call.</b> That is the deliberate default: a deployed
 * environment that forgets to configure the token breaks loudly — the AI platform cannot read the
 * catalog and intake fails immediately — instead of silently accepting an unauthenticated caller.
 * The same convention as the payment webhook secrets.
 */
@ConfigurationProperties(prefix = "popelry.internal")
public class InternalAuthProperties {

  /**
   * Expected value of the {@code X-Internal-Call} header.
   *
   * <p>Local development uses the literal {@code ai-platform} so the AI platform's existing call
   * works unchanged; every deployed environment supplies a random secret from Secrets Manager.
   */
  private String serviceToken = "";

  public String getServiceToken() {
    return serviceToken;
  }

  public void setServiceToken(String serviceToken) {
    this.serviceToken = serviceToken;
  }
}
