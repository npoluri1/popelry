package com.popelry.platform.expert.service;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.popelry.platform.auth.repository.UserRepository;
import com.popelry.platform.catalog.repository.CatalogRepository;
import com.popelry.platform.catalog.service.TranslationService;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import com.popelry.platform.expert.repository.ExpertRepository;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Expert profiles: the supply side of the marketplace.
 *
 * <p>The central rule of this class is that <b>completeness is validated before publication, and
 * publication is the only route to discoverability</b>. A profile that is published but has no
 * slots produces a search result nobody can book, and a customer who cannot book learns not to try
 * again. So {@link #publish} refuses, names every missing piece at once, and search filters on
 * {@code profile_published_at}.
 *
 * <p>Missing pieces are reported as a list rather than one at a time. A form that rejects a
 * submission, then rejects it again for the next field, then again, is the most common way supply
 * onboarding loses people — they fill in the whole form repeatedly to be told one thing at a time.
 */
@Service
public class ExpertProfileService {

  /**
   * The locale a profile must have before publication, because it terminates the fallback chain.
   */
  private static final String BASE_LOCALE = "en";

  private static final Set<String> PRICING_MODELS = Set.of("PER_MINUTE", "FIXED", "BOTH");
  private static final Set<String> FLUENCY_LEVELS =
      Set.of("BASIC", "CONVERSATIONAL", "FLUENT", "NATIVE");

  private final ExpertRepository experts;
  private final UserRepository users;
  private final CatalogRepository catalog;
  private final TrustScoreService trustScores;
  private final TranslationService translations;

  public ExpertProfileService(
      ExpertRepository experts,
      UserRepository users,
      CatalogRepository catalog,
      TrustScoreService trustScores,
      TranslationService translations) {
    this.experts = experts;
    this.users = users;
    this.catalog = catalog;
    this.trustScores = trustScores;
    this.translations = translations;
  }

  // -------------------------------------------------------------------- owner

  /**
   * The caller's expert row, created on first access.
   *
   * <p>Lazily ensured rather than created at role grant. Role grant happens inside registration,
   * where the country's currency has not necessarily been resolved yet, and a failure there would
   * fail the registration — turning an optional supply step into a login-blocking one.
   */
  @Transactional
  public ExpertRepository.ExpertRow requireExpert(UUID userId) {
    UserRepository.Account account =
        users
            .findById(userId)
            .orElseThrow(() -> new BusinessRuleException(ErrorCode.NOT_FOUND, "No such account"));
    String currency =
        catalog
            .countryCurrency(account.countryCode())
            .orElseThrow(
                () ->
                    new BusinessRuleException(
                        ErrorCode.UNSUPPORTED_COUNTRY, "No currency configured for this market"));

    // Seed the city from the account's preferred city. It is the best guess available, and an
    // expert who registered in Bengaluru should not have to select Bengaluru again.
    UUID cityId = users.profile(userId).map(UserRepository.Profile::preferredCityId).orElse(null);
    UUID expertId = experts.ensureExpert(userId, account.countryCode(), cityId, currency);
    return experts
        .findById(expertId)
        .orElseThrow(
            () ->
                new BusinessRuleException(
                    ErrorCode.INTERNAL_ERROR, "The expert profile could not be created"));
  }

  public ExpertProfileView myProfile(UUID userId) {
    return toView(requireExpert(userId));
  }

  /**
   * Turns a customer into an expert.
   *
   * <p>There is no separate "expert" signup form. Someone who has used the marketplace and now
   * wants to earn on it is already registered, and sending them through registration again would
   * either create a second account or be a login wall with extra steps.
   *
   * <p>Idempotent: calling it twice is the same as calling it once, which matters because it is the
   * first call of an onboarding flow that can be resumed.
   *
   * <p>The access token does not gain the role until it is refreshed. That is deliberate rather
   * than a gap: expert endpoints are gated on being authenticated and acting on your own record,
   * not on holding a role, so the new expert can start on their profile in the same session.
   */
  @Transactional
  public ExpertProfileView applyAsExpert(UUID userId) {
    UserRepository.Account account =
        users
            .findById(userId)
            .orElseThrow(() -> new BusinessRuleException(ErrorCode.NOT_FOUND, "No such account"));
    users.assignRole(userId, "EXPERT", account.countryCode());
    return toView(requireExpert(userId));
  }

  /** The fields an expert controls directly. Publishing is separate and gated. */
  @Transactional
  public ExpertProfileView updateMine(
      UUID userId,
      Integer experienceYears,
      UUID cityId,
      String pricingModel,
      Long pricePerMinuteMinor,
      Long fixedPriceMinor,
      String status) {
    ExpertRepository.ExpertRow expert = requireExpert(userId);
    String countryCode = expert.countryCode();

    if (experienceYears != null && (experienceYears < 0 || experienceYears > 80)) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR, "Experience must be between 0 and 80 years");
    }
    if (cityId != null && !catalog.cityInCountry(cityId, countryCode)) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "That city is not in your country",
          Map.of("city_id", cityId, "country_code", countryCode));
    }
    if (pricingModel != null && !PRICING_MODELS.contains(pricingModel)) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "Pricing model must be one of " + PRICING_MODELS,
          Map.of("pricing_model", pricingModel));
    }
    validatePrice(pricePerMinuteMinor, fixedPriceMinor, pricingModel, expert);

    experts.updateProfile(
        expert.id(),
        experienceYears,
        cityId,
        pricingModel,
        pricePerMinuteMinor,
        fixedPriceMinor,
        status);
    return toView(reload(expert.id()));
  }

  /**
   * A price of zero is rejected.
   *
   * <p>Zero is almost never intentional — it is an empty form field that arrived as {@code 0}. An
   * expert who meant "free intro call" sets a FIXED price with a duration, not a zero rate; leaving
   * zero through means the pricing engine computes a booking that costs nothing and the ledger
   * records a consultation against no revenue.
   */
  private void validatePrice(
      Long pricePerMinuteMinor,
      Long fixedPriceMinor,
      String requestedModel,
      ExpertRepository.ExpertRow expert) {
    if (pricePerMinuteMinor != null && pricePerMinuteMinor <= 0) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR, "The per-minute price must be greater than zero");
    }
    if (fixedPriceMinor != null && fixedPriceMinor <= 0) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR, "The fixed price must be greater than zero");
    }

    // Validate against the model that will be in force after this update, not the stored one.
    String effectiveModel = requestedModel != null ? requestedModel : expert.pricingModel();
    long perMinute =
        pricePerMinuteMinor != null
            ? pricePerMinuteMinor
            : expert.pricePerMinuteMinor() == null ? 0 : expert.pricePerMinuteMinor();
    long fixed =
        fixedPriceMinor != null
            ? fixedPriceMinor
            : expert.fixedPriceMinor() == null ? 0 : expert.fixedPriceMinor();

    if (("PER_MINUTE".equals(effectiveModel) || "BOTH".equals(effectiveModel)) && perMinute <= 0) {
      throw new BusinessRuleException(
          ErrorCode.PRICING_NOT_CONFIGURED,
          "Set a per-minute price, or change your pricing model",
          Map.of("pricing_model", effectiveModel));
    }
    if (("FIXED".equals(effectiveModel) || "BOTH".equals(effectiveModel)) && fixed <= 0) {
      throw new BusinessRuleException(
          ErrorCode.PRICING_NOT_CONFIGURED,
          "Set a fixed price, or change your pricing model",
          Map.of("pricing_model", effectiveModel));
    }
  }

  /** Headline and bio for one locale. The profile is translated; the expert is not duplicated. */
  @Transactional
  public void putHeadline(UUID userId, String locale, String headline, String bio) {
    ExpertRepository.ExpertRow expert = requireExpert(userId);
    String language = locale == null ? "" : locale.trim().toLowerCase(Locale.ROOT);
    if (!experts.activeLanguageCodes().contains(language)) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          language + " is not an active language",
          Map.of("locale", language));
    }
    if (headline == null || headline.isBlank() || headline.trim().length() > 200) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR, "A headline is required and must be at most 200 characters");
    }
    if (bio != null && bio.length() > 2000) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR, "A bio must be at most 2000 characters");
    }
    experts.upsertTranslation(expert.id(), language, headline.trim(), bio);
  }

  /** Replaces the skill set. Proficiency is 1–5 and defaults to 3, which reads as "competent". */
  @Transactional
  public void setSkills(UUID userId, Map<UUID, Integer> proficiencyBySkill) {
    ExpertRepository.ExpertRow expert = requireExpert(userId);
    Map<UUID, Integer> normalised = new LinkedHashMap<>();
    proficiencyBySkill.forEach(
        (skillId, level) -> {
          if (!experts.skillExists(skillId)) {
            throw new BusinessRuleException(
                ErrorCode.VALIDATION_ERROR, "No such skill", Map.of("skill_id", skillId));
          }
          int value = level == null ? 3 : level;
          if (value < 1 || value > 5) {
            throw new BusinessRuleException(
                ErrorCode.VALIDATION_ERROR,
                "Proficiency is 1 to 5",
                Map.of("skill_id", skillId, "proficiency_level", value));
          }
          normalised.put(skillId, value);
        });
    experts.replaceSkills(expert.id(), normalised);
  }

  /** Replaces the languages spoken, with a fluency level each. */
  @Transactional
  public void setLanguages(UUID userId, Map<String, String> fluencyByLanguage) {
    ExpertRepository.ExpertRow expert = requireExpert(userId);
    List<String> active = experts.activeLanguageCodes();
    Map<String, String> normalised = new LinkedHashMap<>();
    fluencyByLanguage.forEach(
        (code, fluency) -> {
          String language = code == null ? "" : code.trim().toLowerCase(Locale.ROOT);
          if (!active.contains(language)) {
            throw new BusinessRuleException(
                ErrorCode.VALIDATION_ERROR, language + " is not an active language");
          }
          String level =
              fluency == null || fluency.isBlank()
                  ? "FLUENT"
                  : fluency.trim().toUpperCase(Locale.ROOT);
          if (!FLUENCY_LEVELS.contains(level)) {
            throw new BusinessRuleException(
                ErrorCode.VALIDATION_ERROR,
                "Fluency must be one of " + FLUENCY_LEVELS,
                Map.of("language_code", language, "fluency", level));
          }
          normalised.put(language, level);
        });
    experts.replaceLanguages(expert.id(), normalised);
  }

  // ---------------------------------------------------------------- publication

  /**
   * Publishes the profile, or refuses and lists everything that is missing.
   *
   * <p>Verification is checked first and separately from completeness, because it returns 403
   * rather than 400: it is not something the expert can fix by filling in a field, and telling them
   * "add a slot" when the actual blocker is an unreviewed ID document sends them to the wrong
   * screen.
   */
  @Transactional
  public PublicationResult publish(UUID userId) {
    ExpertRepository.ExpertRow expert = requireExpert(userId);

    if (!"VERIFIED".equals(expert.verificationStatus())) {
      throw new BusinessRuleException(
          ErrorCode.EXPERT_NOT_VERIFIED,
          "Your identity has not been verified yet, so your profile cannot be published",
          Map.of("verification_status", String.valueOf(expert.verificationStatus())));
    }

    List<String> missing = missingForPublication(expert);
    if (!missing.isEmpty()) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "Your profile is not ready to publish",
          Map.of("missing", missing));
    }

    Instant publishedAt =
        expert.profilePublishedAt() == null ? Instant.now() : expert.profilePublishedAt();
    experts.setPublished(expert.id(), publishedAt);
    // The score is computed at publication so a newly discoverable expert has a ranking
    // immediately,
    // rather than appearing with a zero until something else triggers a recompute.
    trustScores.recompute(expert.id());

    return new PublicationResult(expert.id(), true, publishedAt);
  }

  /** Withdraws the profile from search without deleting it. Bookings already made still stand. */
  @Transactional
  public PublicationResult unpublish(UUID userId) {
    ExpertRepository.ExpertRow expert = requireExpert(userId);
    experts.setPublished(expert.id(), null);
    return new PublicationResult(expert.id(), false, null);
  }

  /**
   * Everything standing between this profile and publication.
   *
   * <p>Public and pure so the onboarding UI can render it as a checklist before the expert presses
   * publish. A gate the expert cannot see until they fail it is a gate they fail.
   */
  public List<String> missingForPublication(ExpertRepository.ExpertRow expert) {
    List<String> missing = new ArrayList<>();

    // A published profile with no name is not a profile. The rule is here rather than on the card
    // because a card that has to invent a fallback name is a card that shows "Expert 4f2a" to a
    // customer who is deciding whether to trust a stranger.
    boolean hasDisplayName =
        users
            .profile(expert.userId())
            .map(p -> p.displayName() != null && !p.displayName().isBlank())
            .orElse(false);
    if (!hasDisplayName) {
      missing.add("display_name");
    }

    boolean hasHeadline =
        experts
            .translation(expert.id(), BASE_LOCALE)
            .map(t -> !t.headline().isBlank())
            .orElse(false);
    if (!hasHeadline) {
      missing.add("headline");
    }
    if (experts.skills(expert.id()).isEmpty()) {
      missing.add("skills");
    }
    if (experts.languages(expert.id()).isEmpty()) {
      missing.add("languages");
    }
    if (!pricingConfigured(expert)) {
      missing.add("pricing");
    }
    if (!experts.hasActiveSlot(expert.id())) {
      missing.add("availability");
    }
    return missing;
  }

  private static boolean pricingConfigured(ExpertRepository.ExpertRow expert) {
    String model = expert.pricingModel();
    if (model == null) {
      return false;
    }
    boolean perMinute = expert.pricePerMinuteMinor() != null && expert.pricePerMinuteMinor() > 0;
    boolean fixed = expert.fixedPriceMinor() != null && expert.fixedPriceMinor() > 0;
    return switch (model) {
      case "PER_MINUTE" -> perMinute;
      case "FIXED" -> fixed;
      case "BOTH" -> perMinute && fixed;
      default -> false;
    };
  }

  // -------------------------------------------------------------------- search

  /**
   * Published, verified experts.
   *
   * <p>The category filter is expressed by the client as a key ({@code AI_TECHNOLOGY}) because that
   * is what URLs and the catalogue carry; it is resolved to an id here rather than exposed as a
   * UUID in every client request.
   */
  public SearchPage search(
      String countryCode,
      UUID categoryId,
      String categoryKey,
      UUID skillId,
      String languageCode,
      boolean availableNowOnly,
      Long priceMaxMinor,
      Double minRating,
      int limit,
      int offset,
      String locale) {
    // A key is accepted as well as an id because that is what a category URL carries. Resolving it
    // here, rather than making every client look up the id first, keeps the browse path one
    // request.
    if (categoryId == null && categoryKey != null && !categoryKey.isBlank()) {
      categoryId =
          catalog
              .categoryByKey(categoryKey.trim().toUpperCase(Locale.ROOT))
              .map(CatalogRepository.CategoryRow::id)
              .orElseThrow(
                  () ->
                      new BusinessRuleException(
                          ErrorCode.NOT_FOUND,
                          "No such category",
                          Map.of("category", categoryKey)));
    }

    int pageSize = Math.max(1, Math.min(limit <= 0 ? 20 : limit, 50));
    int start = Math.max(0, offset);

    List<ExpertRepository.SearchRow> rows =
        experts.search(
            countryCode == null || countryCode.isBlank()
                ? null
                : countryCode.trim().toUpperCase(Locale.ROOT),
            categoryId,
            skillId,
            languageCode == null || languageCode.isBlank() ? null : languageCode.trim(),
            availableNowOnly,
            priceMaxMinor,
            minRating,
            pageSize,
            start);

    Set<UUID> ids = new LinkedHashSet<>();
    rows.forEach(row -> ids.add(row.id()));
    Map<UUID, List<ExpertRepository.ExpertSkillRow>> skillsByExpert = experts.skillsFor(ids);
    Map<UUID, List<ExpertRepository.ExpertLanguageRow>> languagesByExpert =
        experts.languagesFor(ids);

    // Skill names are display strings, so they resolve through the key store — one batched lookup
    // for the whole page rather than one per card.
    Set<String> nameKeys = new LinkedHashSet<>();
    skillsByExpert.values().forEach(list -> list.forEach(skill -> nameKeys.add(skill.nameKey())));
    Map<String, String> skillLabels = translations.resolveAll(nameKeys, locale);

    List<ExpertCard> cards =
        rows.stream()
            .map(
                row ->
                    toCard(
                        row,
                        skillsByExpert.getOrDefault(row.id(), List.of()),
                        languagesByExpert.getOrDefault(row.id(), List.of()),
                        skillLabels))
            .toList();

    return new SearchPage(cards, pageSize, start);
  }

  /** A single expert's public profile. Unpublished profiles are not found, not "forbidden". */
  public PublicExpertView publicProfile(UUID expertId, String locale) {
    ExpertRepository.ExpertRow expert =
        experts
            .findById(expertId)
            .filter(ExpertRepository.ExpertRow::published)
            .filter(row -> "ACTIVE".equals(row.status()))
            .filter(row -> "VERIFIED".equals(row.verificationStatus()))
            .orElseThrow(
                () ->
                    new BusinessRuleException(
                        ErrorCode.NOT_FOUND, "No such expert", Map.of("expert_id", expertId)));

    Set<String> nameKeys = new LinkedHashSet<>();
    experts.skills(expert.id()).forEach(skill -> nameKeys.add(skill.nameKey()));
    Map<String, String> skillLabels = translations.resolveAll(nameKeys, locale);

    return new PublicExpertView(
        expert.id(),
        displayNameOf(expert),
        bestTranslation(expert.id(), locale),
        experts.skills(expert.id()).stream()
            .map(
                skill ->
                    new SkillView(
                        skill.skillId(),
                        skill.key(),
                        skillLabels.get(skill.nameKey()),
                        skill.proficiencyLevel()))
            .toList(),
        experts.languages(expert.id()).stream()
            .map(
                language ->
                    new LanguageView(
                        language.languageCode(),
                        language.name(),
                        language.nativeName(),
                        language.fluency()))
            .toList(),
        expert.countryCode(),
        expert.cityId(),
        expert.experienceYears(),
        expert.pricingModel(),
        expert.pricePerMinuteMinor(),
        expert.fixedPriceMinor(),
        expert.currency(),
        expert.ratingAvg(),
        expert.ratingCount(),
        expert.completedConsultations(),
        expert.availabilityStillValid(Instant.now()),
        trustScores.breakdown(expert),
        expert.profilePublishedAt());
  }

  // ------------------------------------------------------------------ helpers

  private ExpertProfileView toView(ExpertRepository.ExpertRow expert) {
    Set<String> nameKeys = new LinkedHashSet<>();
    experts.skills(expert.id()).forEach(skill -> nameKeys.add(skill.nameKey()));
    Map<String, String> skillLabels = translations.resolveAll(nameKeys, "en");

    return new ExpertProfileView(
        expert.id(),
        expert.userId(),
        expert.countryCode(),
        expert.cityId(),
        expert.experienceYears(),
        expert.verificationStatus(),
        expert.status(),
        expert.pricingModel(),
        expert.pricePerMinuteMinor(),
        expert.fixedPriceMinor(),
        expert.currency(),
        expert.published(),
        expert.profilePublishedAt(),
        expert.availableNow(),
        expert.availableUntil(),
        missingForPublication(expert),
        bestTranslation(expert.id(), BASE_LOCALE),
        experts.translations(expert.id()).stream()
            .map(t -> new HeadlineView(t.locale(), t.headline(), t.bio()))
            .toList(),
        experts.skills(expert.id()).stream()
            .map(
                skill ->
                    new SkillView(
                        skill.skillId(),
                        skill.key(),
                        skillLabels.get(skill.nameKey()),
                        skill.proficiencyLevel()))
            .toList(),
        experts.languages(expert.id()).stream()
            .map(
                language ->
                    new LanguageView(
                        language.languageCode(),
                        language.name(),
                        language.nativeName(),
                        language.fluency()))
            .toList(),
        trustScores.breakdown(expert),
        experts.documents(expert.id()).stream()
            .map(
                document ->
                    new DocumentView(
                        document.id(),
                        document.docType(),
                        document.originalFilename(),
                        document.mimeType(),
                        document.scanStatus(),
                        document.expiresAt(),
                        document.uploadedAt()))
            .toList(),
        experts.approvedVerificationTypes(expert.id()));
  }

  /**
   * The best available headline for a locale.
   *
   * <p>Reuses the same fallback chain as the catalogue rather than inventing a second one. A
   * profile page that shows English while the surrounding page is Telugu looks broken even though
   * nothing failed.
   */
  private HeadlineView bestTranslation(UUID expertId, String locale) {
    for (String language : TranslationService.fallbackChain(locale)) {
      Optional<ExpertRepository.ProfileTranslationRow> found =
          experts.translation(expertId, language);
      if (found.isPresent() && !found.get().headline().isBlank()) {
        return new HeadlineView(found.get().locale(), found.get().headline(), found.get().bio());
      }
    }
    return new HeadlineView(null, "", null);
  }

  private ExpertCard toCard(
      ExpertRepository.SearchRow row,
      List<ExpertRepository.ExpertSkillRow> skills,
      List<ExpertRepository.ExpertLanguageRow> languages,
      Map<String, String> skillLabels) {
    return new ExpertCard(
        row.id(),
        // Published profiles always have a name — it is part of the publication gate — so the
        // fallback is unreachable for anything this search can return. It exists so a profile
        // unpublished mid-request renders as an unnamed card rather than a null in the payload.
        row.displayName() == null ? "" : row.displayName(),
        bestTranslation(row.id(), BASE_LOCALE).headline(),
        skills.stream()
            .map(
                skill ->
                    new SkillView(
                        skill.skillId(),
                        skill.key(),
                        skillLabels.get(skill.nameKey()),
                        skill.proficiencyLevel()))
            .toList(),
        languages.stream().map(ExpertRepository.ExpertLanguageRow::languageCode).toList(),
        row.countryCode(),
        row.cityId(),
        row.experienceYears(),
        row.pricingModel(),
        row.pricePerMinuteMinor(),
        row.fixedPriceMinor(),
        row.currency(),
        row.ratingAvg(),
        row.ratingCount(),
        row.responseRate(),
        row.repeatCustomerRate(),
        row.completedConsultations(),
        row.availableNow() && row.profilePublishedAt() != null,
        resolvedTrustScore(row));
  }

  /**
   * The score to show on a card: the materialised one, or a live computation when there is none.
   *
   * <p>The stored score is only written when a verification decision or a publication happens, so
   * an expert seeded or onboarded by another route has no row and would render as a zero. A
   * published, verified expert <em>cannot</em> legitimately score zero — verification alone is 25
   * points — so zero is unambiguously "not computed yet" and the live formula is used instead.
   * Without this the card and the profile page disagree, and the card is the one that looks broken.
   */
  private static double resolvedTrustScore(ExpertRepository.SearchRow row) {
    if (row.trustScore() > 0.0) {
      return row.trustScore();
    }
    return TrustScoreService.scoreOfMetrics(
        new TrustScoreService.ExpertMetrics(
            row.verificationStatus(),
            row.ratingAvg(),
            row.ratingCount(),
            row.responseRate(),
            row.completedConsultations(),
            row.repeatCustomerRate(),
            row.cancellationRate()));
  }

  /** The account's display name, or an empty string when none has been set. */
  private String displayNameOf(ExpertRepository.ExpertRow expert) {
    return users.profile(expert.userId()).map(UserRepository.Profile::displayName).orElse("");
  }

  private ExpertRepository.ExpertRow reload(UUID expertId) {
    return experts
        .findById(expertId)
        .orElseThrow(() -> new BusinessRuleException(ErrorCode.NOT_FOUND, "No such expert"));
  }

  // ------------------------------------------------------------------- views

  public record ExpertProfileView(
      @JsonProperty("expert_id") UUID expertId,
      @JsonProperty("user_id") UUID userId,
      @JsonProperty("country_code") String countryCode,
      @JsonProperty("city_id") UUID cityId,
      @JsonProperty("experience_years") int experienceYears,
      @JsonProperty("verification_status") String verificationStatus,
      @JsonProperty("account_status") String accountStatus,
      @JsonProperty("pricing_model") String pricingModel,
      @JsonProperty("price_per_minute_minor") Long pricePerMinuteMinor,
      @JsonProperty("fixed_price_minor") Long fixedPriceMinor,
      @JsonProperty("currency") String currency,
      @JsonProperty("published") boolean published,
      @JsonProperty("published_at") Instant publishedAt,
      @JsonProperty("available_now") boolean availableNow,
      @JsonProperty("available_until") Instant availableUntil,
      @JsonProperty("missing_for_publication") List<String> missingForPublication,
      @JsonProperty("headline") HeadlineView headline,
      @JsonProperty("translations") List<HeadlineView> translations,
      @JsonProperty("skills") List<SkillView> skills,
      @JsonProperty("languages") List<LanguageView> languages,
      @JsonProperty("trust_score") TrustScoreService.TrustScoreView trustScore,
      @JsonProperty("documents") List<DocumentView> documents,
      @JsonProperty("approved_verifications") List<String> approvedVerifications) {}

  public record PublicExpertView(
      @JsonProperty("expert_id") UUID expertId,
      @JsonProperty("name") String name,
      @JsonProperty("headline") HeadlineView headline,
      @JsonProperty("skills") List<SkillView> skills,
      @JsonProperty("languages") List<LanguageView> languages,
      @JsonProperty("country_code") String countryCode,
      @JsonProperty("city_id") UUID cityId,
      @JsonProperty("experience_years") int experienceYears,
      @JsonProperty("pricing_model") String pricingModel,
      @JsonProperty("price_per_minute_minor") Long pricePerMinuteMinor,
      @JsonProperty("fixed_price_minor") Long fixedPriceMinor,
      @JsonProperty("currency") String currency,
      @JsonProperty("rating_avg") double ratingAvg,
      @JsonProperty("rating_count") int ratingCount,
      @JsonProperty("completed_consultations") int completedConsultations,
      @JsonProperty("available_now") boolean availableNow,
      @JsonProperty("trust_score") TrustScoreService.TrustScoreView trustScore,
      @JsonProperty("published_at") Instant publishedAt) {}

  public record ExpertCard(
      @JsonProperty("expert_id") UUID expertId,
      @JsonProperty("name") String name,
      @JsonProperty("headline") String headline,
      @JsonProperty("skills") List<SkillView> skills,
      @JsonProperty("languages") List<String> languages,
      @JsonProperty("country_code") String countryCode,
      @JsonProperty("city_id") UUID cityId,
      @JsonProperty("experience_years") int experienceYears,
      @JsonProperty("pricing_model") String pricingModel,
      @JsonProperty("price_per_minute_minor") Long pricePerMinuteMinor,
      @JsonProperty("fixed_price_minor") Long fixedPriceMinor,
      @JsonProperty("currency") String currency,
      @JsonProperty("rating_avg") double ratingAvg,
      @JsonProperty("rating_count") int ratingCount,
      @JsonProperty("response_rate") double responseRate,
      @JsonProperty("repeat_customer_rate") double repeatCustomerRate,
      @JsonProperty("completed_consultations") int completedConsultations,
      @JsonProperty("available_now") boolean availableNow,
      @JsonProperty("trust_score") double trustScore) {}

  public record HeadlineView(
      @JsonProperty("locale") String locale,
      @JsonProperty("headline") String headline,
      @JsonProperty("bio") String bio) {}

  public record SkillView(
      @JsonProperty("skill_id") UUID skillId,
      @JsonProperty("key") String key,
      @JsonProperty("name") String name,
      @JsonProperty("proficiency_level") int proficiencyLevel) {}

  public record LanguageView(
      @JsonProperty("language_code") String languageCode,
      @JsonProperty("name") String name,
      @JsonProperty("native_name") String nativeName,
      @JsonProperty("fluency") String fluency) {}

  public record DocumentView(
      @JsonProperty("document_id") UUID documentId,
      @JsonProperty("doc_type") String docType,
      @JsonProperty("original_filename") String originalFilename,
      @JsonProperty("mime_type") String mimeType,
      @JsonProperty("scan_status") String scanStatus,
      @JsonProperty("expires_at") Instant expiresAt,
      @JsonProperty("uploaded_at") Instant uploadedAt) {}

  public record PublicationResult(
      @JsonProperty("expert_id") UUID expertId,
      @JsonProperty("published") boolean published,
      @JsonProperty("published_at") Instant publishedAt) {}

  public record SearchPage(
      @JsonProperty("experts") List<ExpertCard> experts,
      @JsonProperty("limit") int limit,
      @JsonProperty("offset") int offset) {}
}
