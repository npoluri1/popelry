package com.popelry.platform.payment.webhook;

import com.popelry.platform.common.web.ApiResponse;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * The webhook dead-letter queue, operator surface.
 *
 * <p>Staff-only, same authority shape as the refund endpoints: reviewing a failed payment event is
 * moving-money-adjacent governance. The queue shows everything authentic-but-unapplied — {@code
 * FAILED} and {@code DEAD_LETTERED} — oldest first, and replay re-runs the stored verbatim payload
 * through the same resolution the original delivery used. An event is never edited to make it
 * apply; if it cannot apply, it stays queued and says so.
 */
@RestController
@RequestMapping("/v1/admin/webhooks/payments")
@PreAuthorize(
    "hasAnyAuthority('ROLE_SUPPORT','ROLE_COMPLIANCE','ROLE_ADMIN','ROLE_SUPER_ADMIN','ROLE_COUNTRY_ADMIN')")
public class AdminWebhookController {

  private final PaymentWebhookService webhooks;

  public AdminWebhookController(PaymentWebhookService webhooks) {
    this.webhooks = webhooks;
  }

  /** The queue, oldest first. */
  @GetMapping("/dead-letter")
  public ApiResponse<List<Map<String, Object>>> deadLetter() {
    return ApiResponse.ok(
        webhooks.deadLettered().stream().map(AdminWebhookController::toView).toList());
  }

  /**
   * One queued event, flattened to the API's snake_case shape. The payload is carried verbatim: an
   * operator replaying an event needs the bytes the provider actually sent, not a summary.
   */
  private static Map<String, Object> toView(ProviderEventRepository.ProviderEventRow row) {
    Map<String, Object> view = new java.util.LinkedHashMap<>();
    view.put("id", row.id().toString());
    view.put("provider", row.provider());
    view.put("provider_event_id", row.providerEventId());
    view.put("event_type", row.eventType());
    view.put("status", row.status());
    view.put("receive_count", row.receiveCount());
    view.put("created_at", row.createdAt() == null ? null : row.createdAt().toString());
    view.put("processed_at", row.processedAt() == null ? null : row.processedAt().toString());
    view.put("payload", row.payload());
    return view;
  }

  /** Re-runs one dead-lettered event through the same resolution as its original delivery. */
  @PostMapping("/{eventId}/replay")
  public ResponseEntity<ApiResponse<Map<String, String>>> replay(@PathVariable UUID eventId) {
    String outcome = webhooks.replay(eventId);
    HttpStatus status = "STILL_DEAD_LETTERED".equals(outcome) ? HttpStatus.CONFLICT : HttpStatus.OK;
    return ResponseEntity.status(status)
        .body(ApiResponse.ok(Map.of("outcome", outcome, "event_id", eventId.toString())));
  }
}
