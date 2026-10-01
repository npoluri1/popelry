package com.popelry.platform.auth;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyFactory;
import java.security.NoSuchAlgorithmException;
import java.security.interfaces.RSAPrivateKey;
import java.security.interfaces.RSAPublicKey;
import java.security.spec.InvalidKeySpecException;
import java.security.spec.PKCS8EncodedKeySpec;
import java.util.Base64;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * The RSA key pair that signs and verifies this service's own tokens.
 *
 * <p>Exists because we are the issuer as well as the verifier. The alternative — an external OIDC
 * provider — is a configuration change away, not a rewrite: drop this bean, provide a {@code
 * JwtDecoder} from the provider's JWK set, and everything downstream (the filter chain, the
 * scope-to-authority mapping, the JWKS endpoint) is unchanged. What would <em>not</em> survive that
 * swap is the signing half, which is why it is its own class.
 *
 * <p>Key material is read from Secrets Manager via a mounted file or an environment variable, never
 * from the repository. A generated key is permitted only when {@code
 * popelry.auth.key.fail-on-ephemeral} is false, which the non-local profiles set — see {@link
 * AuthProperties.Key#failOnEphemeral} for why a per-task generated key is an outage rather than an
 * inconvenience.
 */
@Component
public class SigningKeyProvider {

  private static final Logger log = LoggerFactory.getLogger(SigningKeyProvider.class);

  private static final String PEM_HEADER = "-----BEGIN PRIVATE KEY-----";
  private static final String PEM_FOOTER = "-----END PRIVATE KEY-----";

  private final RSAPrivateKey privateKey;
  private final RSAPublicKey publicKey;
  private final String keyId;
  private final boolean ephemeral;

  public SigningKeyProvider(AuthProperties properties) {
    this.keyId = properties.getKey().getId();
    AuthProperties.Key config = properties.getKey();

    String pem = resolvePem(config);
    if (pem != null) {
      this.privateKey = parsePkcs8(pem);
      this.ephemeral = false;
    } else {
      this.privateKey = generate();
      this.ephemeral = true;
    }

    // Derived from the private key rather than loaded separately. Two halves of
    // a mismatched pair is a configuration error that cannot be detected from
    // either half alone, and this removes the possibility entirely.
    this.publicKey = derivePublicKey(this.privateKey);

    if (ephemeral) {
      if (config.isFailOnEphemeral()) {
        throw new IllegalStateException(
            "popelry.auth.key.fail-on-ephemeral is set and no signing key was supplied. "
                + "Set popelry.auth.key.private-key-file (preferred) or "
                + "popelry.auth.key.private-key-pem. A generated key differs per process, "
                + "so tokens signed by one instance are rejected by the next.");
      }
      log.warn(
          "No signing key configured; generated an ephemeral RSA-2048 key with kid '{}'. "
              + "Tokens will not survive a restart and will not verify across instances. "
              + "This is expected locally and is an outage anywhere else.",
          keyId);
    } else {
      log.info("Loaded signing key with kid '{}' (ephemeral={}).", keyId, false);
    }
  }

  /**
   * Reads the key from a mounted file, else from an inline value. Returns null when neither is set,
   * which is the signal to generate.
   */
  private String resolvePem(AuthProperties.Key config) {
    String file = config.getPrivateKeyFile();
    if (file != null && !file.isBlank()) {
      try {
        return Files.readString(Path.of(file.trim()), StandardCharsets.UTF_8);
      } catch (IOException e) {
        // A missing or unreadable mount is a deployment fault, not a reason to
        // silently fall back to a generated key: the service would start,
        // mint tokens, and reject them on the next task.
        throw new IllegalStateException(
            "Could not read popelry.auth.key.private-key-file at '" + file.trim() + "'", e);
      }
    }
    String inline = config.getPrivateKeyPem();
    if (inline != null && !inline.isBlank()) {
      return inline;
    }
    return null;
  }

  private RSAPrivateKey parsePkcs8(String pem) {
    byte[] der = decodePem(pem);
    try {
      return (RSAPrivateKey)
          KeyFactory.getInstance("RSA").generatePrivate(new PKCS8EncodedKeySpec(der));
    } catch (NoSuchAlgorithmException | InvalidKeySpecException e) {
      throw new IllegalStateException(
          "Signing key is not a PKCS#8 RSA private key. Convert it with: "
              + "openssl pkcs8 -topk8 -nocrypt -in key.pem -out key-pkcs8.pem",
          e);
    }
  }

  /**
   * Strips the PEM armour and base64-decodes the body. Tolerates a value that arrived
   * base64-encoded with no armour at all, because Secrets Manager values are routinely stored in
   * that shape and the difference is not worth a startup failure.
   */
  private byte[] decodePem(String pem) {
    String trimmed = pem.trim();
    if (trimmed.contains(PEM_HEADER)) {
      int start = trimmed.indexOf(PEM_HEADER) + PEM_HEADER.length();
      int end = trimmed.indexOf(PEM_FOOTER);
      if (end < start) {
        throw new IllegalStateException("Signing key PEM has a header with no matching footer.");
      }
      trimmed = trimmed.substring(start, end).replaceAll("\\s", "");
    }
    try {
      return Base64.getDecoder().decode(trimmed);
    } catch (IllegalArgumentException e) {
      throw new IllegalStateException("Signing key is not valid base64.", e);
    }
  }

  private RSAPrivateKey generate() {
    try {
      return (RSAPrivateKey) KeyPairGeneratorHolder.generate().getPrivate();
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException("RSA key generation is unavailable in this JVM.", e);
    }
  }

  /**
   * Recovers the modulus and public exponent from the private key's CRT parameters. Signed with
   * RS256, so verification only ever needs the public half; deriving it here means a JWKS served by
   * this instance is always consistent with the tokens it verifies.
   */
  private RSAPublicKey derivePublicKey(RSAPrivateKey privateKey) {
    if (!(privateKey instanceof java.security.interfaces.RSAPrivateCrtKey crt)) {
      // Only the CRT form carries the public exponent. A bare RSAPrivateKey
      // means the key was not materialised through KeyPairGenerator, and the
      // failure would otherwise surface much later as a JWK set with no
      // modulus.
      throw new IllegalStateException(
          "Signing key does not expose CRT parameters, so the public key cannot be derived.");
    }
    try {
      return (RSAPublicKey)
          KeyFactory.getInstance("RSA")
              .generatePublic(
                  new java.security.spec.RSAPublicKeySpec(
                      crt.getModulus(), crt.getPublicExponent()));
    } catch (NoSuchAlgorithmException | InvalidKeySpecException e) {
      throw new IllegalStateException("Could not derive the public key from the signing key.", e);
    }
  }

  public RSAPrivateKey privateKey() {
    return privateKey;
  }

  public RSAPublicKey publicKey() {
    return publicKey;
  }

  public String keyId() {
    return keyId;
  }

  /** True when the key was generated at startup and will not survive a restart. */
  public boolean isEphemeral() {
    return ephemeral;
  }

  /** Isolates the checked exception so the constructor reads linearly. */
  private static final class KeyPairGeneratorHolder {
    static java.security.KeyPair generate() throws NoSuchAlgorithmException {
      java.security.KeyPairGenerator generator = java.security.KeyPairGenerator.getInstance("RSA");
      generator.initialize(2048);
      return generator.generateKeyPair();
    }

    private KeyPairGeneratorHolder() {}
  }
}
