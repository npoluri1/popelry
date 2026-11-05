package com.popelry.platform.call;

import static org.assertj.core.api.Assertions.assertThat;

import com.popelry.platform.call.config.CallProperties;
import com.popelry.platform.call.service.CallTokenProvider;
import com.popelry.platform.call.service.DevCallTokenProvider;
import java.time.Duration;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * Stage 7, item C4 — the local call-token adapter.
 *
 * <p>A call token is a real credential: it authorizes joining a room for a bounded time. These
 * tests assert the three ways it must fail closed — a tampered claim, an expired token, and a token
 * signed with a different key — because each is an attempt to join a call the server did not
 * authorize.
 */
class DevCallTokenProviderTest {

  private static CallProperties properties(String secret) {
    CallProperties properties = new CallProperties();
    properties.setSigningSecret(secret);
    return properties;
  }

  @Test
  @DisplayName("a minted token validates back to the same call, user and room")
  void mintThenValidate() {
    DevCallTokenProvider provider = new DevCallTokenProvider(properties("test-secret"));
    UUID callId = UUID.randomUUID();
    UUID userId = UUID.randomUUID();

    CallTokenProvider.MintedToken minted =
        provider.mint(
            new CallTokenProvider.CallTokenRequest(
                callId, userId, "room-1", "CUSTOMER", Duration.ofMinutes(15)));

    assertThat(minted.token()).isNotBlank();
    var claims = provider.validate(minted.token());
    assertThat(claims).isPresent();
    assertThat(claims.get().callId()).isEqualTo(callId);
    assertThat(claims.get().userId()).isEqualTo(userId);
    assertThat(claims.get().roomName()).isEqualTo("room-1");
    assertThat(claims.get().role()).isEqualTo("CUSTOMER");
  }

  @Test
  @DisplayName("a token with a tampered claim is refused")
  void tamperedClaimIsRefused() {
    DevCallTokenProvider provider = new DevCallTokenProvider(properties("test-secret"));
    CallTokenProvider.MintedToken minted =
        provider.mint(
            new CallTokenProvider.CallTokenRequest(
                UUID.randomUUID(),
                UUID.randomUUID(),
                "room-1",
                "CUSTOMER",
                Duration.ofMinutes(15)));

    // Flip one character of the encoded claims, leaving the signature untouched.
    String token = minted.token();
    char flipped = token.charAt(0) == 'A' ? 'B' : 'A';
    String tampered = flipped + token.substring(1);

    assertThat(provider.validate(tampered)).isEmpty();
  }

  @Test
  @DisplayName("an expired token is refused")
  void expiredTokenIsRefused() {
    DevCallTokenProvider provider = new DevCallTokenProvider(properties("test-secret"));
    CallTokenProvider.MintedToken minted =
        provider.mint(
            new CallTokenProvider.CallTokenRequest(
                UUID.randomUUID(), UUID.randomUUID(), "room-1", "EXPERT", Duration.ofSeconds(-1)));

    assertThat(provider.validate(minted.token())).isEmpty();
  }

  @Test
  @DisplayName("a token signed with another key is refused")
  void aDifferentKeyCannotValidate() {
    DevCallTokenProvider signer = new DevCallTokenProvider(properties("secret-one"));
    DevCallTokenProvider verifier = new DevCallTokenProvider(properties("secret-two"));
    CallTokenProvider.MintedToken minted =
        signer.mint(
            new CallTokenProvider.CallTokenRequest(
                UUID.randomUUID(),
                UUID.randomUUID(),
                "room-1",
                "CUSTOMER",
                Duration.ofMinutes(15)));

    assertThat(verifier.validate(minted.token())).isEmpty();
  }

  @Test
  @DisplayName("the stored hash is a SHA-256 hex and matches the raw token")
  void hashIsStableAndMatches() {
    assertThat(DevCallTokenProvider.hash("token")).hasSize(64);
    assertThat(DevCallTokenProvider.hash("token")).isEqualTo(DevCallTokenProvider.hash("token"));
    assertThat(DevCallTokenProvider.hash("token")).isNotEqualTo(DevCallTokenProvider.hash("other"));
  }
}
