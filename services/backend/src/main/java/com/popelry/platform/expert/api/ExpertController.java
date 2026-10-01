package com.popelry.platform.expert.api;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.popelry.platform.auth.AuthenticatedPrincipal;
import com.popelry.platform.common.web.ApiResponse;
import com.popelry.platform.expert.service.ExpertAvailabilityService;
import com.popelry.platform.expert.service.ExpertProfileService;
import com.popelry.platform.expert.service.ExpertVerificationService;
import io.swagger.v3.oas.annotations.Operation;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpHeaders;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Expert profile and supply management.
 *
 * <p>The surface splits in two, and the split is reflected in the class layout: everything under
 * {@code /me} acts on the caller's own expert record and takes the user id from the token, while
 * the list and detail reads are public and act on whoever the id names.
 *
 * <p>There is no {@code /v1/experts/{id}/edit} for an admin. An admin who needs to change an
 * expert's prices is performing that expert's action, and giving administrators a second write path
 * to the same rows is how two sources of truth start. Admin power over supply is verification and
 * suspension, both of which are their own endpoints.
 */
@RestController
@RequestMapping("/v1/experts")
public class ExpertController {

  private final ExpertProfileService profiles;
  private final ExpertAvailabilityService availability;
  private final ExpertVerificationService verifications;

  public ExpertController(
      ExpertProfileService profiles,
      ExpertAvailabilityService availability,
      ExpertVerificationService verifications) {
    this.profiles = profiles;
    this.availability = availability;
    this.verifications = verifications;
  }

  // -------------------------------------------------------------------- public

  /**
   * Published, verified experts.
   *
   * <p>Filters follow API_SPEC §"GET /v1/experts". Offset pagination rather than the cursor in the
   * spec: the spec's cursor is a ranking-stability concern that belongs with the matching engine in
   * Stage 3, and a cursor that does not encode the sort key is an offset with extra steps.
   */
  @GetMapping
  @Operation(summary = "Search published experts")
  public ApiResponse<ExpertProfileService.SearchPage> list(
      @RequestParam(required = false, name = "country_code") String countryCode,
      @RequestParam(required = false, name = "category_id") UUID categoryId,
      @RequestParam(required = false, name = "category") String categoryKey,
      @RequestParam(required = false, name = "skill_id") UUID skillId,
      @RequestParam(required = false) String language,
      @RequestParam(required = false, name = "available_now", defaultValue = "false")
          boolean availableNow,
      @RequestParam(required = false, name = "price_max_minor") Long priceMaxMinor,
      @RequestParam(required = false, name = "min_rating") Double minRating,
      @RequestParam(required = false, defaultValue = "20") int limit,
      @RequestParam(required = false, defaultValue = "0") int offset,
      @RequestParam(required = false) String locale,
      @RequestHeader(value = HttpHeaders.ACCEPT_LANGUAGE, required = false) String acceptLanguage) {
    return ApiResponse.ok(
        profiles.search(
            countryCode,
            categoryId,
            categoryKey,
            skillId,
            language,
            availableNow,
            priceMaxMinor,
            minRating,
            limit,
            offset,
            locale == null || locale.isBlank() ? firstLanguage(acceptLanguage) : locale));
  }

  @GetMapping("/{expertId}")
  public ApiResponse<ExpertProfileService.PublicExpertView> detail(
      @PathVariable UUID expertId,
      @RequestParam(required = false) String locale,
      @RequestHeader(value = HttpHeaders.ACCEPT_LANGUAGE, required = false) String acceptLanguage) {
    return ApiResponse.ok(
        profiles.publicProfile(
            expertId, locale == null || locale.isBlank() ? firstLanguage(acceptLanguage) : locale));
  }

  /** A published expert's standing weekly slots, so a customer can see when they are free. */
  @GetMapping("/{expertId}/availability")
  public ApiResponse<List<ExpertAvailabilityService.Accessibility>> availability(
      @PathVariable UUID expertId) {
    return ApiResponse.ok(availability.publicSlots(expertId));
  }

  // ------------------------------------------------------------------------ me

  @GetMapping("/me")
  public ApiResponse<ExpertProfileService.ExpertProfileView> me(@AuthenticationPrincipal Jwt jwt) {
    return ApiResponse.ok(profiles.myProfile(AuthenticatedPrincipal.from(jwt).userId()));
  }

  /**
   * Starts expert onboarding.
   *
   * <p>Granting the role here rather than at registration keeps the two sign-up paths separate: a
   * customer becomes an expert when they decide to, and the decision is one call. Idempotent, so a
   * client that retries after a timeout does not create a second expert.
   */
  @PostMapping("/apply")
  public ApiResponse<ExpertProfileService.ExpertProfileView> apply(
      @AuthenticationPrincipal Jwt jwt) {
    return ApiResponse.ok(profiles.applyAsExpert(AuthenticatedPrincipal.from(jwt).userId()));
  }

  @PatchMapping("/me")
  public ApiResponse<ExpertProfileService.ExpertProfileView> updateMe(
      @AuthenticationPrincipal Jwt jwt, @RequestBody UpdateProfileRequest request) {
    return ApiResponse.ok(
        profiles.updateMine(
            AuthenticatedPrincipal.from(jwt).userId(),
            request.experienceYears(),
            request.cityId(),
            request.pricingModel(),
            request.pricePerMinuteMinor(),
            request.fixedPriceMinor(),
            request.accountStatus()));
  }

  @PutMapping("/me/headline")
  public ApiResponse<Void> putHeadline(
      @AuthenticationPrincipal Jwt jwt, @Valid @RequestBody HeadlineRequest request) {
    profiles.putHeadline(
        AuthenticatedPrincipal.from(jwt).userId(),
        request.locale(),
        request.headline(),
        request.bio());
    return ApiResponse.ok(null);
  }

  /**
   * Replaces the skill set.
   *
   * <p>A map keyed by skill id in the body, but a list in the JSON: an object keyed by UUID reads
   * badly in a client and cannot express order. Duplicate ids collapse to the last value, which is
   * the useful behaviour for a form that sent the same skill twice.
   */
  @PutMapping("/me/skills")
  public ApiResponse<Void> putSkills(
      @AuthenticationPrincipal Jwt jwt, @Valid @RequestBody SkillsRequest request) {
    Map<UUID, Integer> proficiency = new LinkedHashMap<>();
    for (SkillEntry entry : request.skills()) {
      proficiency.put(entry.skillId(), entry.proficiencyLevel());
    }
    profiles.setSkills(AuthenticatedPrincipal.from(jwt).userId(), proficiency);
    return ApiResponse.ok(null);
  }

  @PutMapping("/me/languages")
  public ApiResponse<Void> putLanguages(
      @AuthenticationPrincipal Jwt jwt, @Valid @RequestBody LanguagesRequest request) {
    Map<String, String> fluency = new LinkedHashMap<>();
    for (LanguageEntry entry : request.languages()) {
      fluency.put(entry.languageCode(), entry.fluency());
    }
    profiles.setLanguages(AuthenticatedPrincipal.from(jwt).userId(), fluency);
    return ApiResponse.ok(null);
  }

  @PostMapping("/me/publish")
  public ApiResponse<ExpertProfileService.PublicationResult> publish(
      @AuthenticationPrincipal Jwt jwt) {
    return ApiResponse.ok(profiles.publish(AuthenticatedPrincipal.from(jwt).userId()));
  }

  @PostMapping("/me/unpublish")
  public ApiResponse<ExpertProfileService.PublicationResult> unpublish(
      @AuthenticationPrincipal Jwt jwt) {
    return ApiResponse.ok(profiles.unpublish(AuthenticatedPrincipal.from(jwt).userId()));
  }

  // ----------------------------------------------------------- my availability

  @GetMapping("/me/slots")
  public ApiResponse<List<ExpertAvailabilityService.Accessibility>> mySlots(
      @AuthenticationPrincipal Jwt jwt) {
    return ApiResponse.ok(availability.slots(AuthenticatedPrincipal.from(jwt).userId()));
  }

  @PostMapping("/me/slots")
  public ApiResponse<ExpertAvailabilityService.Accessibility> addSlot(
      @AuthenticationPrincipal Jwt jwt, @Valid @RequestBody SlotRequest request) {
    return ApiResponse.ok(
        availability.addSlot(
            AuthenticatedPrincipal.from(jwt).userId(),
            request.kind(),
            request.dayOfWeek(),
            request.startTime(),
            request.endTime(),
            request.timezone(),
            request.validFrom(),
            request.validTo()));
  }

  @DeleteMapping("/me/slots/{slotId}")
  public ApiResponse<Void> removeSlot(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID slotId) {
    availability.removeSlot(AuthenticatedPrincipal.from(jwt).userId(), slotId);
    return ApiResponse.ok(null);
  }

  /**
   * Claims availability for the next {@code minutes}.
   *
   * <p>{@code POST} rather than {@code PUT}: it is an assertion that expires, not a resource whose
   * state is set. The response says when it lapses so the client can show a countdown.
   */
  @PostMapping("/me/available-now")
  public ApiResponse<ExpertAvailabilityService.Presence> goAvailable(
      @AuthenticationPrincipal Jwt jwt,
      @RequestBody(required = false) AvailableNowRequest request) {
    return ApiResponse.ok(
        availability.assertPresence(
            AuthenticatedPrincipal.from(jwt).userId(), request == null ? null : request.minutes()));
  }

  @DeleteMapping("/me/available-now")
  public ApiResponse<ExpertAvailabilityService.Presence> goOffline(
      @AuthenticationPrincipal Jwt jwt) {
    return ApiResponse.ok(availability.clearPresence(AuthenticatedPrincipal.from(jwt).userId()));
  }

  // -------------------------------------------------------------- my documents

  @GetMapping("/me/documents")
  public ApiResponse<List<ExpertProfileService.DocumentView>> myDocuments(
      @AuthenticationPrincipal Jwt jwt) {
    return ApiResponse.ok(verifications.documents(AuthenticatedPrincipal.from(jwt).userId()));
  }

  /**
   * Registers an uploaded document.
   *
   * <p>The file itself goes straight to object storage; this call records where it landed and opens
   * the verification case. Streaming a passport through the API would put it in the request log
   * buffer and the error tracker, which is not where identity documents belong.
   */
  @PostMapping("/me/documents")
  public ApiResponse<ExpertVerificationService.Submission> submitDocument(
      @AuthenticationPrincipal Jwt jwt, @Valid @RequestBody DocumentRequest request) {
    return ApiResponse.ok(
        verifications.submitDocument(
            AuthenticatedPrincipal.from(jwt).userId(),
            request.docType(),
            request.storageKey(),
            request.originalFilename(),
            request.mimeType(),
            request.sizeBytes(),
            request.checksum(),
            request.expiresAt()));
  }

  /**
   * The current verification state.
   *
   * <p>What the onboarding checklist reads: which documents are on file, which types are approved,
   * and therefore what the publish button will do when pressed.
   */
  @GetMapping("/me/verifications")
  public ApiResponse<VerificationSummary> myVerifications(@AuthenticationPrincipal Jwt jwt) {
    UUID userId = AuthenticatedPrincipal.from(jwt).userId();
    ExpertProfileService.ExpertProfileView profile = profiles.myProfile(userId);
    return ApiResponse.ok(
        new VerificationSummary(
            profile.verificationStatus(),
            profile.approvedVerifications(),
            verifications.documents(userId),
            profile.missingForPublication()));
  }

  // ------------------------------------------------------------------- helpers

  /**
   * The first language tag from Accept-Language, matching {@code CatalogController}'s handling.
   * Only the language subtag is taken so {@code te-IN} and {@code te} resolve to the same
   * catalogue.
   */
  private static String firstLanguage(String acceptLanguage) {
    if (acceptLanguage == null || acceptLanguage.isBlank()) {
      return "en";
    }
    String first = acceptLanguage.split(",")[0].trim();
    if (first.isEmpty() || "*".equals(first)) {
      return "en";
    }
    String tag = first.replace('_', '-');
    int dash = tag.indexOf('-');
    return (dash > 0 ? tag.substring(0, dash) : tag).toLowerCase(java.util.Locale.ROOT);
  }

  // ------------------------------------------------------------------ payloads

  public record UpdateProfileRequest(
      @JsonProperty("experience_years") Integer experienceYears,
      @JsonProperty("city_id") UUID cityId,
      @JsonProperty("pricing_model") String pricingModel,
      @JsonProperty("price_per_minute_minor") Long pricePerMinuteMinor,
      @JsonProperty("fixed_price_minor") Long fixedPriceMinor,
      @JsonProperty("account_status") String accountStatus) {}

  public record HeadlineRequest(
      @NotBlank @Size(max = 10) String locale,
      @NotBlank @Size(max = 200) String headline,
      @Size(max = 2000) String bio) {}

  public record SkillsRequest(@Valid List<SkillEntry> skills) {}

  public record SkillEntry(
      @JsonProperty("skill_id") UUID skillId,
      @JsonProperty("proficiency_level") Integer proficiencyLevel) {}

  public record LanguagesRequest(@Valid List<LanguageEntry> languages) {}

  public record LanguageEntry(@JsonProperty("language_code") String languageCode, String fluency) {}

  public record SlotRequest(
      String kind,
      @JsonProperty("day_of_week") Short dayOfWeek,
      @JsonProperty("start_time") LocalTime startTime,
      @JsonProperty("end_time") LocalTime endTime,
      String timezone,
      @JsonProperty("valid_from") LocalDate validFrom,
      @JsonProperty("valid_to") LocalDate validTo) {}

  public record AvailableNowRequest(Integer minutes) {}

  public record DocumentRequest(
      @JsonProperty("doc_type") @NotBlank String docType,
      @JsonProperty("storage_key") @NotBlank String storageKey,
      @JsonProperty("original_filename") String originalFilename,
      @JsonProperty("mime_type") String mimeType,
      @JsonProperty("size_bytes") Long sizeBytes,
      String checksum,
      @JsonProperty("expires_at") Instant expiresAt) {}

  public record VerificationSummary(
      @JsonProperty("verification_status") String verificationStatus,
      @JsonProperty("approved_verifications") List<String> approvedVerifications,
      @JsonProperty("documents") List<ExpertProfileService.DocumentView> documents,
      @JsonProperty("missing_for_publication") List<String> missingForPublication) {}
}
