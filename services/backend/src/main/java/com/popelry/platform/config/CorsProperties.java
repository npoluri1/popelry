package com.popelry.platform.config;

import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Cross-origin origins allowed to call the API from a browser.
 *
 * <p>Empty by default, and that is the important part: an unset list means no CORS at all, so a
 * deployed environment cannot accidentally allow a browser origin it never chose. The web app does
 * not need this — it proxies through its own server-side route handlers — but the mobile web builds
 * (`mobile-rn` and Flutter) run the API calls in the browser and are therefore subject to the
 * same-origin policy.
 *
 * <p>Only the {@code local} profile sets it, to the three dev ports the apps are served on.
 */
@ConfigurationProperties(prefix = "popelry.cors")
public class CorsProperties {

  /** Exact origins, scheme and port included. Never {@code *} when a credential can be sent. */
  private List<String> allowedOrigins = List.of();

  public List<String> getAllowedOrigins() {
    return allowedOrigins;
  }

  public void setAllowedOrigins(List<String> allowedOrigins) {
    this.allowedOrigins = allowedOrigins;
  }
}
