package com.popelry.platform.auth.service;

/** Verifies a provider id_token and returns the identity it asserts. */
public interface SocialTokenVerifier {

  /** Provider code, matching the API's {@code provider} field: {@code GOOGLE} or {@code APPLE}. */
  String provider();

  /**
   * @param idToken the OpenID Connect id_token from the client
   * @return the verified identity
   * @throws com.popelry.platform.common.error.BusinessRuleException when the token is invalid or
   *     the provider is not configured
   */
  SocialPrincipal verify(String idToken);

  /** The identity a provider asserts. The subject is the identity; the email is a hint. */
  record SocialPrincipal(String provider, String subject, String email, boolean emailVerified) {}
}
