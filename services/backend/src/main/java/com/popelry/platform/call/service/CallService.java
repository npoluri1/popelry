package com.popelry.platform.call.service;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.popelry.platform.booking.service.BookingService;
import com.popelry.platform.call.config.CallProperties;
import com.popelry.platform.call.repository.CallRepository;
import com.popelry.platform.call.repository.CallRepository.CallContext;
import com.popelry.platform.call.repository.CallRepository.CallRow;
import com.popelry.platform.common.audit.AuditRepository;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import com.popelry.platform.consultation.service.ConsultationMeter;
import java.time.Instant;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Call sessions — Stage 7, items C3 and C4.
 *
 * <p>The rule that matters here is the Stage 4 one, applied to calls: <b>the client's timer is
 * display-only.</b> A call opens with a server timestamp, closes with a server timestamp, and the
 * billed duration is the difference. {@code client_reported_seconds} is accepted on the wire so an
 * old client is not rejected, and is otherwise ignored — the tamper test in {@code CallFlowTest}
 * sends a deliberately wrong value and asserts it changes nothing.
 *
 * <p>Starting a call also mints its token ({@link CallTokenProvider}), and only the hash of that
 * token is persisted. A raw call token in a database is a join credential at rest; the schema
 * already hashes it, and this service keeps it that way.
 */
@Service
public class CallService {

  private static final Logger log = LoggerFactory.getLogger(CallService.class);

  private final CallRepository calls;
  private final CallTokenProvider tokenProvider;
  private final CallProperties properties;
  private final AuditRepository audit;

  public CallService(
      CallRepository calls,
      CallTokenProvider tokenProvider,
      CallProperties properties,
      AuditRepository audit) {
    this.calls = calls;
    this.tokenProvider = tokenProvider;
    this.properties = properties;
    this.audit = audit;
  }

  /** Opens a call for a booking that is in progress, minting a short-lived join token. */
  @Transactional
  public CallView start(BookingService.Actor actor, UUID bookingId, String channel) {
    CallContext context =
        calls
            .contextForBooking(bookingId)
            .orElseThrow(() -> notFound("No such booking", bookingId));
    if (!context.involves(actor.userId())) {
      throw new BusinessRuleException(
          ErrorCode.FORBIDDEN,
          "You are not a participant in this booking",
          Map.of("booking_id", bookingId.toString()));
    }
    if (!"IN_PROGRESS".equals(context.bookingState())) {
      throw new BusinessRuleException(
          ErrorCode.INVALID_STATE_TRANSITION,
          "A call can only start once the consultation is in progress",
          Map.of("current_state", context.bookingState(), "requested", "CALL"));
    }
    if (context.consultationId() == null) {
      throw new BusinessRuleException(
          ErrorCode.INVALID_STATE_TRANSITION,
          "The consultation has not been started",
          Map.of("booking_id", bookingId.toString()));
    }
    Optional<UUID> alreadyOpen = calls.openCallForConsultation(context.consultationId());
    if (alreadyOpen.isPresent()) {
      throw new BusinessRuleException(
          ErrorCode.DUPLICATE_REQUEST,
          "A call is already active for this consultation",
          Map.of("call_id", alreadyOpen.get().toString()));
    }

    String callChannel = normaliseChannel(channel);
    Instant startedAt = Instant.now();
    UUID callId = UUID.randomUUID();
    String roomName = "room-" + context.consultationId() + "-" + shortId();
    String role = actor.userId().equals(context.customerId()) ? "CUSTOMER" : "EXPERT";

    CallTokenProvider.MintedToken minted =
        tokenProvider.mint(
            new CallTokenProvider.CallTokenRequest(
                callId, actor.userId(), roomName, role, properties.getTokenTtl()));
    calls.insertCall(
        callId,
        context.consultationId(),
        tokenProvider.provider(),
        roomName,
        DevCallTokenProvider.hash(minted.token()),
        callChannel,
        startedAt);

    audit(actor, callId, "CALL_STARTED", "IN_PROGRESS", "ACTIVE");
    return new CallView(
        callId,
        context.consultationId(),
        tokenProvider.provider(),
        roomName,
        callChannel,
        // The token is returned once, here. It is never readable again — only its hash is stored.
        minted.token(),
        minted.expiresAt(),
        startedAt,
        null,
        0L);
  }

  /**
   * Closes a call and meters it from server timestamps.
   *
   * <p>Idempotent: ending an already-ended call returns its recorded duration and does not
   * recompute it, so a retried hangup cannot extend or shorten a bill. {@code
   * clientReportedSeconds} is deliberately not read.
   */
  @Transactional
  public CallView end(BookingService.Actor actor, UUID callId, Long clientReportedSeconds) {
    CallRow call = calls.findCall(callId).orElseThrow(() -> notFound("No such call", callId));
    if (!call.involves(actor.userId())) {
      throw new BusinessRuleException(
          ErrorCode.FORBIDDEN,
          "You are not a participant in this call",
          Map.of("call_id", callId.toString()));
    }
    if (call.endedAtServer() != null) {
      return view(call, call.endedAtServer(), call.consultationMeteredSeconds());
    }

    Instant endedAt = Instant.now();
    long metered =
        ConsultationMeter.meteredSeconds(
            call.startedAtServer(), endedAt, properties.getMaxBillable());
    calls.endCall(callId, endedAt);
    if (call.consultationEndedAt() == null) {
      calls.closeConsultation(call.consultationId(), endedAt, metered, endedBy(call, actor));
    }
    if (clientReportedSeconds != null) {
      // Recorded for no arithmetic. Logging it makes the disregard auditable rather than invisible.
      log.debug(
          "call {} ended; client reported {}s, server metered {}s",
          callId,
          clientReportedSeconds,
          metered);
    }
    audit(actor, callId, "CALL_ENDED", "ACTIVE", "ENDED");
    return view(call, endedAt, metered);
  }

  /** Reads a call the caller participates in. */
  public CallView get(BookingService.Actor actor, UUID callId) {
    CallRow call = calls.findCall(callId).orElseThrow(() -> notFound("No such call", callId));
    if (!call.involves(actor.userId())) {
      throw new BusinessRuleException(
          ErrorCode.FORBIDDEN,
          "You are not a participant in this call",
          Map.of("call_id", callId.toString()));
    }
    return view(call, call.endedAtServer(), call.consultationMeteredSeconds());
  }

  /**
   * Validates a join token against a specific call.
   *
   * <p>Three checks, all needed: the provider accepts the signature and expiry, the token names
   * this call, and its hash matches the one stored when the call was opened. The third is what
   * makes a token minted for a different call useless even if the provider's signature is somehow
   * valid.
   */
  public boolean validateToken(BookingService.Actor actor, UUID callId, String token) {
    CallRow call = calls.findCall(callId).orElseThrow(() -> notFound("No such call", callId));
    if (!call.involves(actor.userId())) {
      throw new BusinessRuleException(
          ErrorCode.FORBIDDEN,
          "You are not a participant in this call",
          Map.of("call_id", callId.toString()));
    }
    Optional<CallTokenProvider.CallTokenClaims> claims = tokenProvider.validate(token);
    if (claims.isEmpty() || !callId.equals(claims.get().callId())) {
      return false;
    }
    return DevCallTokenProvider.hash(token).equals(call.tokenHash());
  }

  // ------------------------------------------------------------------ helpers

  private CallView view(CallRow call, Instant endedAt, long meteredSeconds) {
    return new CallView(
        call.id(),
        call.consultationId(),
        call.providerName(),
        call.roomName(),
        call.channel(),
        // Not re-issued: a token is returned only at start.
        null,
        null,
        call.startedAtServer(),
        endedAt,
        meteredSeconds);
  }

  private static String endedBy(CallRow call, BookingService.Actor actor) {
    if (actor.userId() == null) {
      return "SYSTEM";
    }
    if (actor.userId().equals(call.customerId())) {
      return "CUSTOMER";
    }
    if (actor.userId().equals(call.expertUserId())) {
      return "EXPERT";
    }
    return "SYSTEM";
  }

  private static String normaliseChannel(String channel) {
    String value = channel == null ? "VIDEO" : channel.trim().toUpperCase(java.util.Locale.ROOT);
    if (!value.equals("AUDIO") && !value.equals("VIDEO")) {
      throw new BusinessRuleException(ErrorCode.VALIDATION_ERROR, "channel must be AUDIO or VIDEO");
    }
    return value;
  }

  private static String shortId() {
    return UUID.randomUUID().toString().substring(0, 8);
  }

  private static BusinessRuleException notFound(String message, UUID id) {
    return new BusinessRuleException(ErrorCode.NOT_FOUND, message, Map.of("id", id.toString()));
  }

  private void audit(
      BookingService.Actor actor, UUID callId, String action, String before, String after) {
    try {
      audit.record(
          actor.userId(),
          actor.roles() == null || actor.roles().isEmpty() ? "CUSTOMER" : actor.roles().get(0),
          action,
          "call",
          callId,
          before == null ? null : "{\"state\":\"" + before + "\"}",
          after == null ? null : "{\"state\":\"" + after + "\"}",
          null,
          actor.ipAddress(),
          actor.userAgent(),
          actor.countryCode());
    } catch (RuntimeException auditFailure) {
      // An audit gap is alerted on, not a reason to fail the call the user is in.
      log.warn(
          "audit write failed for call {} action {}: {}",
          callId,
          action,
          auditFailure.getMessage());
    }
  }

  /** The call's wire shape. {@code token} is present only on start. */
  public record CallView(
      UUID id,
      @JsonProperty("consultation_id") UUID consultationId,
      String provider,
      @JsonProperty("room_name") String roomName,
      String channel,
      String token,
      @JsonProperty("token_expires_at") Instant tokenExpiresAt,
      @JsonProperty("started_at_server") Instant startedAtServer,
      @JsonProperty("ended_at_server") Instant endedAtServer,
      @JsonProperty("metered_seconds") long meteredSeconds) {}
}
