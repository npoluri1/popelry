package com.popelry.platform.auth;

import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jose.jwk.KeyUse;
import com.nimbusds.jose.jwk.RSAKey;
import java.util.Map;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * The public half of the signing key, at the conventional location.
 *
 * <p>We do not call this ourselves — our decoder is built in process. It exists so an external
 * verifier (a partner integration, a gateway, a test harness) can validate our tokens without
 * holding a shared secret, which is the reason the tokens are asymmetric in the first place.
 *
 * <p>Public parameters only: {@code toJSONObject(true)} strips the private key. Returning the whole
 * JWK here would publish the signing key, so the {@code true} is load-bearing.
 */
@RestController
public class JwksController {

  private final SigningKeyProvider signingKeys;

  public JwksController(SigningKeyProvider signingKeys) {
    this.signingKeys = signingKeys;
  }

  @GetMapping(path = "/.well-known/jwks.json", produces = MediaType.APPLICATION_JSON_VALUE)
  public Map<String, Object> jwks() {
    RSAKey publicKey =
        new RSAKey.Builder(signingKeys.publicKey())
            .keyID(signingKeys.keyId())
            .keyUse(KeyUse.SIGNATURE)
            .algorithm(com.nimbusds.jose.JWSAlgorithm.RS256)
            .build();
    return new JWKSet(publicKey).toJSONObject(true);
  }
}
