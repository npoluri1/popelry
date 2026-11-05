package com.popelry.platform.call.service;

import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

/**
 * Short-lived call-token minting — Stage 7, item C4.
 *
 * <p>A call token is what authorizes one participant to join one room for a bounded time. It is
 * minted by the server, never by the client, and is deliberately short-lived: a token that leaks
 * cannot be replayed after it expires, and it is scoped to one user and one room.
 *
 * <p>This is an interface because the vendor is not chosen ({@link <a
 * href="docs/STAGE_7_STATUS.md">Stage 7</a>} open item 1). LiveKit, Daily and Twilio each mint a
 * different token shape; the adapter that talks to one of them implements this and nothing above
 * changes. The ships-now adapter signs its own token locally, which makes the whole start/join path
 * testable without an account.
 *
 * <p>{@link #validate} exists so the server — not the media provider — can answer "is this token
 * still good for this call", which is the check the minted-and-validated acceptance test drives. A
 * managed provider may validate on join itself; the adapter is free to implement that as a no-op or
 * a round trip.
 */
public interface CallTokenProvider {

  /** Stable name recorded on the {@code calls} row, e.g. {@code dev}, {@code livekit}. */
  String provider();

  /** Mints a token for one user to join one room. */
  MintedToken mint(CallTokenRequest request);

  /** Validates a previously minted token. Empty when the signature, shape or expiry fails. */
  Optional<CallTokenClaims> validate(String token);

  /** What the service asks for. Never carries anything a client supplied except the room id. */
  record CallTokenRequest(UUID callId, UUID userId, String roomName, String role, Duration ttl) {}

  record MintedToken(String token, Instant expiresAt) {}

  record CallTokenClaims(
      UUID callId, UUID userId, String roomName, String role, Instant expiresAt) {}
}
