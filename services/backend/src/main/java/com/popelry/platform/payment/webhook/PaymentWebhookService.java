package com.popelry.platform.payment.webhook;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.payment.repository.PaymentRepository;
import com.popelry.platform.payment.service.PaymentService;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Applies a verified provider webhook to the payment/ledger path.
 *
 * <p>The ordering is the whole design. The event is <b>persisted before it is applied</b> ({@code
 * provider_events}, V10), so a crash mid-processing leaves a RECEIVED row an operator can replay —
 * never a charge that arrived and vanished. The dedup key is the provider's own event id, because
 * providers retry on any timeout: a redelivered event resolves to the original row and is answered
 * {@code 200} without touching the payment service a second time. What a payment never sees is a
 * second capture — {@code PaymentService.capture} is itself idempotent (compare-and-set), so the
 * dedup here is defence in depth rather than the last line.
 *
 * <p>Outcomes are honest rather than uniform:
 *
 * <ul>
 *   <li>Applied → {@code PROCESSED}, HTTP 200.
 *   <li>Authentic but not applicable (unknown payment id, wrong payment state) → {@code FAILED},
 *       HTTP 200 — the provider should stop retrying; this is not a transport failure.
 *   <li>Stored but unresolvable → {@code DEAD_LETTERED}, HTTP 202 — held for operator replay
 *       through {@code POST /v1/admin/webhooks/payments/{eventId}/replay}.
 * </ul>
 */
@Service
public class PaymentWebhookService {

  private static final Logger log = LoggerFactory.getLogger(PaymentWebhookService.class);

  private final ProviderEventRepository events;
  private final PaymentRepository payments;
  private final PaymentService paymentService;
  private final ObjectMapper objectMapper;

  public PaymentWebhookService(
      ProviderEventRepository events,
      PaymentRepository payments,
      PaymentService paymentService,
      ObjectMapper objectMapper) {
    this.events = events;
    this.paymentService = paymentService;
    this.payments = payments;
    this.objectMapper = objectMapper;
  }

  /**
   * Processes one verified webhook body. The caller has already checked the signature; nothing here
   * decides authenticity — only applicability.
   *
   * @return the HTTP status the webhook endpoint should answer with
   */
  @Transactional
  public int process(String provider, String providerEventId, String eventType, String rawBody) {
    ProviderEventRepository.ProviderEventRow event =
        events.record(provider, providerEventId, eventType, rawBody);

    if ("PROCESSED".equals(event.status())) {
      return 200; // Redelivery of an applied event. The first answer stands.
    }

    JsonNode body;
    try {
      body = objectMapper.readTree(rawBody);
    } catch (Exception unparseable) {
      log.warn("webhook {} has an unparseable body; dead-lettered", event.id());
      events.markDeadLettered(event.id());
      return 202;
    }

    UUID paymentId = resolvePaymentId(body);
    if (paymentId == null) {
      // Nothing to apply it to. Kept, not dropped: the operator replays once the mapping is known.
      log.warn("webhook {} names no resolvable payment; dead-lettered", event.id());
      events.markDeadLettered(event.id());
      return 202;
    }

    String providerPaymentId = providerPaymentIdOf(body);
    try {
      // The system actor: the platform learns a payment is captured from the provider, never from
      // a principal. The audit row records the action without fabricating a user.
      paymentService.capture(
          new PaymentService.Actor(null, List.of("SYSTEM"), null, null, "provider-webhook"),
          paymentId,
          providerPaymentId);
    } catch (BusinessRuleException notApplicable) {
      // Authentic event, wrong circumstance (already captured differently, unknown state). The
      // provider must not retry forever, so this is a 200 and a FAILED row, not a 5xx.
      log.info(
          "webhook {} not applicable to payment {}: {}",
          event.id(),
          paymentId,
          notApplicable.getMessage());
      events.markFailed(event.id());
      return 200;
    }

    events.markProcessed(event.id());
    return 200;
  }

  /**
   * Operator replay of one dead-lettered event. Re-runs the same resolution against the stored,
   * verbatim payload — the payload is never re-signed or edited, because the journal is evidence.
   */
  @Transactional
  public String replay(UUID eventId) {
    ProviderEventRepository.ProviderEventRow event =
        events
            .byId(eventId)
            .orElseThrow(
                () ->
                    new BusinessRuleException(
                        com.popelry.platform.common.error.ErrorCode.NOT_FOUND,
                        "No such provider event",
                        Map.of("event_id", eventId.toString())));

    int status =
        process(event.provider(), event.providerEventId(), event.eventType(), event.payload());
    return switch (status) {
      case 200 -> "PROCESSED_OR_FAILED";
      case 202 -> "STILL_DEAD_LETTERED";
      default -> "UNEXPECTED_" + status;
    };
  }

  /** The dead-letter queue, oldest first. Reads only; never mutates. */
  @Transactional(readOnly = true)
  public List<ProviderEventRepository.ProviderEventRow> deadLettered() {
    return events.deadLettered(100);
  }

  // ------------------------------------------------------------------ resolution

  /**
   * Finds the popelry payment an event refers to.
   *
   * <p>Accepted, in order: our own {@code payment_id} (what the mock provider and the tests send),
   * {@code data.object.metadata.payment_id} (Stripe's metadata convention), and finally the
   * provider's payment id looked up on the payments table — the column a capture writes.
   */
  private UUID resolvePaymentId(JsonNode body) {
    String direct = firstText(body.path("payment_id"), body.at("/data/object/metadata/payment_id"));
    if (direct != null) {
      try {
        return UUID.fromString(direct);
      } catch (IllegalArgumentException notAUuid) {
        return null;
      }
    }
    String providerPaymentId = providerPaymentIdOf(body);
    if (providerPaymentId == null) {
      return null;
    }
    return payments
        .findByProviderPaymentId(providerPaymentId)
        .map(PaymentRepository.PaymentRow::id)
        .orElse(null);
  }

  /** The provider's own payment reference, if the payload carries one. */
  private String providerPaymentIdOf(JsonNode body) {
    return firstText(
        body.at("/payload/payment/entity/id"),
        body.at("/data/object/id"),
        body.path("provider_payment_id"));
  }

  private static String firstText(JsonNode... candidates) {
    for (JsonNode candidate : candidates) {
      if (candidate != null && candidate.isTextual() && !candidate.asText().isBlank()) {
        return candidate.asText();
      }
    }
    return null;
  }
}
