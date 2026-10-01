package com.popelry.platform.expert.service;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import com.popelry.platform.expert.repository.ExpertRepository;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Verification: the workflow that turns an unverified expert into a bookable one.
 *
 * <p>The model is deliberately two-part, and the split is the point:
 *
 * <ul>
 *   <li>{@code expert_documents} holds the <em>evidence</em> — a storage key, never a public URL.
 *   <li>{@code expert_verifications} holds the <em>decision</em> — who approved it, when, and until
 *       when.
 * </ul>
 *
 * <p>An uploaded document grants nothing by itself. If it did, verification would be "did the
 * expert manage to upload a file", which any expert can do with a photograph of a wall. A document
 * is a claim; a verification row is a decision by a named human.
 *
 * <p>Claiming exists because two reviewers opening the same case is wasted work and produces
 * contradictory decisions. {@code claim} is an atomic conditional update, so the second reviewer
 * gets a no-op rather than a false sense of ownership.
 */
@Service
public class ExpertVerificationService {

  private static final Set<String> DOC_TYPES =
      Set.of("GOVERNMENT_ID", "DEGREE", "CERTIFICATION", "EXPERIENCE_LETTER", "PORTFOLIO", "OTHER");

  private static final Set<String> VERIFICATION_TYPES =
      Set.of("IDENTITY", "QUALIFICATION", "EXPERIENCE");

  private final ExpertRepository experts;
  private final ExpertProfileService profiles;
  private final TrustScoreService trustScores;

  public ExpertVerificationService(
      ExpertRepository experts, ExpertProfileService profiles, TrustScoreService trustScores) {
    this.experts = experts;
    this.profiles = profiles;
    this.trustScores = trustScores;
  }

  // -------------------------------------------------------------- submission

  /**
   * Records a document and opens the case it supports.
   *
   * <p>The caller passes a storage key, never a URL: the bucket is private and access is a
   * short-lived presigned URL issued by whoever needs to look. A document URL in a database is a
   * permanent public link to someone's passport.
   *
   * <p>{@code docType} determines which case is opened, so the expert does not have to understand
   * our verification taxonomy to submit their ID.
   */
  @Transactional
  public Submission submitDocument(
      UUID userId,
      String docType,
      String storageKey,
      String originalFilename,
      String mimeType,
      Long sizeBytes,
      String checksum,
      Instant expiresAt) {
    ExpertRepository.ExpertRow expert = profiles.requireExpert(userId);

    String normalisedDocType = docType == null ? "" : docType.trim().toUpperCase(Locale.ROOT);
    if (!DOC_TYPES.contains(normalisedDocType)) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "Document type must be one of " + DOC_TYPES,
          Map.of("doc_type", normalisedDocType));
    }
    if (storageKey == null || storageKey.isBlank()) {
      throw new BusinessRuleException(ErrorCode.VALIDATION_ERROR, "A storage key is required");
    }
    // Catch the obvious mistake of sending a URL where a key belongs, while it is still a 400 that
    // names the problem instead of a document that is silently public.
    if (storageKey.startsWith("http://") || storageKey.startsWith("https://")) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "Pass the object storage key, not a URL — the bucket is private");
    }

    UUID documentId =
        experts.insertDocument(
            expert.id(),
            normalisedDocType,
            storageKey,
            originalFilename,
            mimeType,
            sizeBytes,
            checksum,
            expiresAt);

    String verificationType = verificationTypeFor(normalisedDocType);
    UUID verificationId =
        experts.openVerification(
            expert.id(),
            verificationType,
            "{\"document_id\":\"" + documentId + "\",\"doc_type\":\"" + normalisedDocType + "\"}");

    // PENDING is the honest status the moment evidence exists but nobody has looked at it.
    if ("UNVERIFIED".equals(expert.verificationStatus())
        || "REJECTED".equals(expert.verificationStatus())
        || "EXPIRED".equals(expert.verificationStatus())) {
      experts.setVerificationStatus(expert.id(), "PENDING");
    }

    return new Submission(
        documentId, verificationId, normalisedDocType, verificationType, "PENDING");
  }

  private static String verificationTypeFor(String docType) {
    return switch (docType) {
      case "GOVERNMENT_ID" -> "IDENTITY";
      case "DEGREE", "CERTIFICATION" -> "QUALIFICATION";
      default -> "EXPERIENCE";
    };
  }

  public List<ExpertProfileService.DocumentView> documents(UUID userId) {
    ExpertRepository.ExpertRow expert = profiles.requireExpert(userId);
    return experts.documents(expert.id()).stream()
        .map(
            document ->
                new ExpertProfileService.DocumentView(
                    document.id(),
                    document.docType(),
                    document.originalFilename(),
                    document.mimeType(),
                    document.scanStatus(),
                    document.expiresAt(),
                    document.uploadedAt()))
        .toList();
  }

  /**
   * The storage key for a document, for the publisher of a short-lived URL. Never in a response.
   */
  public String storageKey(UUID userId, UUID documentId) {
    ExpertRepository.ExpertRow expert = profiles.requireExpert(userId);
    return experts
        .storageKey(documentId, expert.id())
        .orElseThrow(
            () ->
                new BusinessRuleException(
                    ErrorCode.NOT_FOUND, "No such document", Map.of("document_id", documentId)));
  }

  // ----------------------------------------------------------------- review

  /**
   * The review queue, oldest first.
   *
   * <p>Unclaimed cases by default, so a reviewer opening the screen sees work nobody has taken. The
   * country code comes back with each row so a country-scoped administrator can be filtered at the
   * edge of the UI, and the endpoint can be restricted later without reshaping the response.
   */
  public List<QueueItem> queue(boolean includeClaimed, int limit) {
    int size = Math.max(1, Math.min(limit <= 0 ? 50 : limit, 200));
    return experts.verificationQueue(includeClaimed, size).stream()
        .map(
            row ->
                new QueueItem(
                    row.id(),
                    row.expertId(),
                    row.verificationType(),
                    row.status(),
                    row.claimedBy(),
                    row.createdAt(),
                    row.countryCode()))
        .toList();
  }

  /**
   * Takes ownership of a case.
   *
   * <p>Returns the item either way. A reviewer who clicks twice on their own case should not see an
   * error — the outcome they wanted (they own it) is true.
   */
  @Transactional
  public QueueItem claim(UUID verificationId, UUID reviewerId) {
    ExpertRepository.VerificationRow row =
        experts
            .verification(verificationId)
            .orElseThrow(
                () ->
                    new BusinessRuleException(
                        ErrorCode.NOT_FOUND,
                        "No such verification case",
                        Map.of("verification_id", verificationId)));

    if (!"PENDING".equals(row.status())) {
      throw new BusinessRuleException(
          ErrorCode.INVALID_STATE_TRANSITION,
          "This case has already been decided",
          Map.of("status", row.status()));
    }
    // Idempotent for the reviewer who already holds it — they asked for the outcome they have.
    if (reviewerId.equals(row.claimedBy())) {
      return new QueueItem(
          verificationId,
          row.expertId(),
          row.verificationType(),
          row.status(),
          reviewerId,
          null,
          null);
    }
    if (row.claimedBy() != null || !experts.claimVerification(verificationId, reviewerId)) {
      throw new BusinessRuleException(
          ErrorCode.CONCURRENT_MODIFICATION, "Another reviewer claimed this case first");
    }
    return new QueueItem(
        verificationId,
        row.expertId(),
        row.verificationType(),
        row.status(),
        reviewerId,
        null,
        null);
  }

  /**
   * Approves or rejects a case.
   *
   * <p>Approving an IDENTITY case is what flips the expert to VERIFIED, and that is the only place
   * in the system that happens. A separate "mark expert verified" endpoint would be a second route
   * to the same state, and the two would eventually disagree.
   *
   * <p>The expert's overall status is then derived rather than set: REJECTED if the case was
   * rejected, VERIFIED if any identity approval exists, otherwise PENDING. Deriving it means an
   * expert cannot end up VERIFIED with no approved case behind them.
   */
  @Transactional
  public Decision decide(
      UUID verificationId, UUID reviewerId, boolean approve, String notes, Instant expiresAt) {
    ExpertRepository.VerificationRow row =
        experts
            .verification(verificationId)
            .orElseThrow(
                () ->
                    new BusinessRuleException(
                        ErrorCode.NOT_FOUND,
                        "No such verification case",
                        Map.of("verification_id", verificationId)));

    if (!"PENDING".equals(row.status())) {
      throw new BusinessRuleException(
          ErrorCode.INVALID_STATE_TRANSITION,
          "This case has already been decided",
          Map.of("status", row.status()));
    }
    if (!approve && (notes == null || notes.isBlank())) {
      // A rejection with no reason is a support ticket from the expert that nobody can answer.
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR, "A rejection needs a reason the expert will be shown");
    }

    String status = approve ? "APPROVED" : "REJECTED";
    if (!experts.decideVerification(verificationId, status, reviewerId, notes, expiresAt)) {
      throw new BusinessRuleException(
          ErrorCode.CONCURRENT_MODIFICATION, "This case was decided while you were looking at it");
    }

    UUID expertId = row.expertId();
    String resultingStatus =
        !approve
            ? "REJECTED"
            : experts.approvedVerificationTypes(expertId).contains("IDENTITY")
                ? "VERIFIED"
                : "PENDING";
    experts.setVerificationStatus(expertId, resultingStatus);
    // Verification is a quarter of the trust score, so a decision that changes it must change the
    // ranking. Recomputing here rather than on a nightly job means a newly verified expert appears
    // in search with the right position on their first visit.
    trustScores.recompute(expertId);

    return new Decision(verificationId, expertId, status, resultingStatus, notes);
  }

  // -------------------------------------------------------------------- views

  public record Submission(
      @JsonProperty("document_id") UUID documentId,
      @JsonProperty("verification_id") UUID verificationId,
      @JsonProperty("doc_type") String docType,
      @JsonProperty("verification_type") String verificationType,
      @JsonProperty("verification_status") String verificationStatus) {}

  public record QueueItem(
      @JsonProperty("verification_id") UUID verificationId,
      @JsonProperty("expert_id") UUID expertId,
      @JsonProperty("verification_type") String verificationType,
      @JsonProperty("status") String status,
      @JsonProperty("claimed_by") UUID claimedBy,
      @JsonProperty("created_at") Instant createdAt,
      @JsonProperty("country_code") String countryCode) {}

  public record Decision(
      @JsonProperty("verification_id") UUID verificationId,
      @JsonProperty("expert_id") UUID expertId,
      @JsonProperty("status") String status,
      @JsonProperty("expert_verification_status") String expertVerificationStatus,
      @JsonProperty("notes") String notes) {}
}
