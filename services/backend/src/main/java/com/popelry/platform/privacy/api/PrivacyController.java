package com.popelry.platform.privacy.api;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.popelry.platform.auth.AuthenticatedPrincipal;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import com.popelry.platform.common.web.ApiResponse;
import com.popelry.platform.privacy.PrivacyService;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Data-subject rights — Stage 9, {@code COMPLIANCE_MATRIX.md} §3.
 *
 * <p>Both endpoints act on the <em>caller's</em> identity, read from the verified token via {@link
 * AuthenticatedPrincipal}. There is no user id in the path, the query or the body, and there must
 * not be one: an export or erasure that accepts a target id as a parameter is an endpoint that will
 * export or erase anyone, and the access token is the only thing standing between a customer and
 * every other customer's data.
 *
 * <p>That is why the earlier draft read {@code @RequestAttribute("user_id")} and the clients sent
 * {@code x-user-id}. No filter in this application sets that attribute, so those calls failed at
 * runtime, and the header the clients did send was never checked against anything — an
 * unauthenticated caller could name any user id and receive their export. Both are gone.
 */
@RestController
@RequestMapping("/v1/privacy")
public class PrivacyController {

  private static final Logger log = LoggerFactory.getLogger(PrivacyController.class);

  private final PrivacyService privacy;

  public PrivacyController(PrivacyService privacy) {
    this.privacy = privacy;
  }

  /**
   * Right to Access. Returns the subject's own data as JSON.
   *
   * <p>The request is recorded in {@code data_requests} before the work starts and closed when the
   * artefact is ready, so an access request is visible in a queue with a due date rather than
   * existing only as a log line.
   *
   * <p>Returning the body inline is a deliberate limit of the MVP, and it is the right one for
   * "download my data": the subject is the only party who will read it, so a copy in shared object
   * storage behind a presigned URL is a second place the data lives and a second thing to leak. A
   * deployment that needs an artefact store writes the same JSON to the bucket and returns a
   * time-limited link; the collection code above does not change.
   */
  @PostMapping("/export")
  public ApiResponse<ExportView> export(@AuthenticationPrincipal Jwt jwt) {
    AuthenticatedPrincipal principal = AuthenticatedPrincipal.from(jwt);
    UUID userId = principal.userId();

    UUID requestId = privacy.openRequest(userId, "ACCESS");
    String payload = privacy.gatherUserData(userId);
    privacy.completeRequest(requestId, userId, null);

    log.info("privacy: export served for user {} (request {})", userId, requestId);
    return ApiResponse.ok(new ExportView(requestId, userId, payload));
  }

  /**
   * Right to Erasure. Anonymises the caller's own account.
   *
   * <p>No body is read for identity. A {@code reason} may be supplied and is recorded on the audit
   * row, but it is never required and never interpreted.
   */
  @PostMapping("/erase")
  public ApiResponse<ErasureView> erase(
      @AuthenticationPrincipal Jwt jwt,
      @RequestBody(required = false) Map<String, String> request) {
    AuthenticatedPrincipal principal = AuthenticatedPrincipal.from(jwt);
    UUID userId = principal.userId();

    String reason = request == null ? null : request.get("reason");

    // A principal whose subject is not a UUID cannot reach here: the JWT decoder validates `sub`
    // upstream. Guarded anyway so a future claim change fails as a 400 rather than a 500.
    if (userId == null) {
      throw new BusinessRuleException(
          ErrorCode.UNAUTHENTICATED, "the token carries no subject to act on");
    }

    UUID requestId = privacy.openRequest(userId, "ERASURE");
    PrivacyService.ErasureResult result = privacy.eraseUser(userId, actorRole(principal), reason);
    privacy.completeWithoutArtefact(requestId, userId);

    return ApiResponse.ok(new ErasureView(requestId, result.userId(), result.alreadyErasured()));
  }

  /**
   * The role written to {@code audit_logs.actor_role}.
   *
   * <p>There can be several and the column is one string, so the list is recorded whole rather than
   * picking a winner: an erasure authorised by CUSTOMER *and* COMPLIANCE should read as exactly
   * that.
   */
  private static String actorRole(AuthenticatedPrincipal principal) {
    return principal.roles().isEmpty() ? "UNKNOWN" : String.join(",", principal.roles());
  }

  /**
   * @param requestId the {@code data_requests} row, so the export is traceable in the compliance
   *     queue.
   * @param userId echoed so the caller can see the request was served for <em>them</em> and not for
   *     whoever the token might have been copied from.
   * @param data the export as JSON <em>text</em>, not a nested object. The dataset is assembled and
   *     serialised once by the service; re-parsing it into a tree here would double the memory
   *     footprint of the largest request in the product for no benefit.
   */
  public record ExportView(
      @JsonProperty("request_id") UUID requestId,
      @JsonProperty("user_id") UUID userId,
      String data) {}

  /**
   * @param alreadyErasured true when the account was already anonymised. Not an error — a subject
   *     who presses the button twice has succeeded twice, and telling them otherwise would be
   *     wrong.
   */
  public record ErasureView(
      @JsonProperty("request_id") UUID requestId,
      @JsonProperty("user_id") UUID userId,
      @JsonProperty("already_erased") boolean alreadyErasured) {}
}
