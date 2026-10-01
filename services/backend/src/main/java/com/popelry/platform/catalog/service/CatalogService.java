package com.popelry.platform.catalog.service;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.popelry.platform.catalog.repository.CatalogRepository;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;

/**
 * The public catalogue.
 *
 * <p>Everything a client needs to render browse and search: countries with their configured
 * currency and payment provider, the category tree, skills, and cities.
 *
 * <p>Two properties are load-bearing, and both are why this is a service rather than a thin
 * controller over the repository:
 *
 * <ol>
 *   <li><b>No display string is stored anywhere.</b> Every name is resolved from the translation
 *       key store on each request, so adding Hindi to the catalogue is a row and not a deployment.
 *       See {@link TranslationService}.
 *   <li><b>Tree assembly is one query per table plus one per language.</b> A naive implementation
 *       resolves each node's label separately — five categories, thirteen subcategories and
 *       seventeen services is 35 round trips for one page. The keys are collected first and
 *       resolved in a single batched call per language in the fallback chain.
 * </ol>
 *
 * <p>Reads filter on {@code is_active}. A withdrawn category disappearing from browse is the entire
 * point of having the flag; leaving it visible but unbookable is how a catalogue accumulates dead
 * ends.
 */
@Service
public class CatalogService {

  private final CatalogRepository catalog;
  private final TranslationService translations;

  public CatalogService(CatalogRepository catalog, TranslationService translations) {
    this.catalog = catalog;
    this.translations = translations;
  }

  // ------------------------------------------------------------------ countries

  /**
   * Supported countries, with the configuration the client must not hard-code.
   *
   * <p>Currency and payment provider come from {@code country_config}, not from the client, because
   * the currency shown and the processor used are market decisions that change without an app
   * release. A client that hard-codes Razorpay cannot be launched in a Stripe market without a
   * store submission.
   */
  public List<CountryView> countries() {
    return catalog.countries().stream().map(CatalogService::toView).toList();
  }

  /** One country, or a 404 the client can act on rather than an empty object. */
  public CountryView country(String code) {
    if (code == null || code.isBlank()) {
      throw new BusinessRuleException(ErrorCode.VALIDATION_ERROR, "country code is required");
    }
    return catalog
        .country(code.trim().toUpperCase(Locale.ROOT))
        .map(CatalogService::toView)
        .orElseThrow(
            () ->
                new BusinessRuleException(
                    ErrorCode.UNSUPPORTED_COUNTRY,
                    "We do not operate in " + code + " yet",
                    Map.of("country_code", code)));
  }

  // ----------------------------------------------------------------- categories

  /**
   * The full category tree, localised.
   *
   * <p>Assembled from three flat reads rather than recursive queries. Depth is fixed at three
   * (category → subcategory → service), and a catalog that nests arbitrarily deep is a modelling
   * mistake here: the third level is what gets priced, and pricing needs a stable depth.
   */
  public List<CategoryView> categoryTree(String locale) {
    List<CatalogRepository.CategoryRow> roots =
        catalog.categories().stream().filter(c -> c.parentId() == null).toList();
    List<CatalogRepository.SubcategoryRow> subcategories = catalog.subcategories();
    List<CatalogRepository.ServiceRow> services = catalog.services();

    // Collect every key up front so labels resolve in one batched call per language.
    Set<String> keys = new LinkedHashSet<>();
    for (CatalogRepository.CategoryRow category : roots) {
      keys.add(categoryKey(category.key()));
    }
    for (CatalogRepository.SubcategoryRow subcategory : subcategories) {
      keys.add(subcategoryKey(subcategory.key()));
    }
    for (CatalogRepository.ServiceRow service : services) {
      keys.add(serviceKey(service));
    }
    Map<String, String> labels = translations.resolveAll(keys, locale);

    Map<UUID, List<CatalogRepository.ServiceRow>> servicesBySubcategory = new LinkedHashMap<>();
    for (CatalogRepository.ServiceRow service : services) {
      servicesBySubcategory
          .computeIfAbsent(service.subcategoryId(), k -> new ArrayList<>())
          .add(service);
    }

    Map<UUID, List<CatalogRepository.SubcategoryRow>> subcategoriesByCategory =
        new LinkedHashMap<>();
    for (CatalogRepository.SubcategoryRow subcategory : subcategories) {
      subcategoriesByCategory
          .computeIfAbsent(subcategory.categoryId(), k -> new ArrayList<>())
          .add(subcategory);
    }

    List<CategoryView> tree = new ArrayList<>(roots.size());
    for (CatalogRepository.CategoryRow category : roots) {
      List<SubcategoryView> children = new ArrayList<>();
      for (CatalogRepository.SubcategoryRow subcategory :
          subcategoriesByCategory.getOrDefault(category.id(), List.of())) {
        List<ServiceView> serviceViews =
            servicesBySubcategory.getOrDefault(subcategory.id(), List.of()).stream()
                .map(
                    service ->
                        new ServiceView(
                            service.id(),
                            service.key(),
                            labels.get(serviceKey(service)),
                            service.requiresOnsite()))
                .toList();
        children.add(
            new SubcategoryView(
                subcategory.id(),
                subcategory.key(),
                labels.get(subcategoryKey(subcategory.key())),
                subcategory.sortOrder(),
                serviceViews));
      }

      tree.add(
          new CategoryView(
              category.id(),
              category.key(),
              labels.get(categoryKey(category.key())),
              category.icon(),
              category.sortOrder(),
              category.requiresVerification(),
              category.isRegulated(),
              children));
    }
    return tree;
  }

  // --------------------------------------------------------------- skills, cities

  /** Skills offered for declaration on an expert profile, localised. */
  public List<SkillView> skills(String locale) {
    List<CatalogRepository.SkillRow> rows = catalog.skills();
    Set<String> keys = new LinkedHashSet<>();
    rows.forEach(skill -> keys.add(skill.nameKey()));
    Map<String, String> labels = translations.resolveAll(keys, locale);

    return rows.stream()
        .map(
            skill ->
                new SkillView(
                    skill.id(), skill.key(), labels.get(skill.nameKey()), skill.categoryId()))
        .toList();
  }

  /**
   * Cities in a country.
   *
   * <p>Not localised. A city name is a proper noun: "Bengaluru" is what a customer types and what
   * the address carries, and transliterating it into the interface language breaks matching with
   * anything the customer already has.
   */
  public List<CityView> cities(String countryCode) {
    return catalog.cities(countryCode).stream()
        .map(city -> new CityView(city.id(), city.name(), city.countryCode()))
        .toList();
  }

  // ------------------------------------------------------------------ key scheme

  /**
   * Translation keys are derived, not stored, for taxonomy rows.
   *
   * <p>{@code categories.key} is a stable machine identifier ({@code AI_TECHNOLOGY}); the display
   * string lives in the key store under {@code category.ai_technology}. Deriving it means an admin
   * adding a category cannot forget to wire up a translation key — they add one translation row and
   * the category renders.
   *
   * <p>Services are the exception: they carry {@code description_key}, because a service name is
   * prose ("Pre-purchase inspection") and should not be constrained by a machine identifier.
   */
  static String categoryKey(String categoryKey) {
    return "category." + categoryKey.toLowerCase(Locale.ROOT);
  }

  static String subcategoryKey(String subcategoryKey) {
    return "subcategory." + subcategoryKey.toLowerCase(Locale.ROOT);
  }

  static String serviceKey(CatalogRepository.ServiceRow service) {
    return service.descriptionKey() != null && !service.descriptionKey().isBlank()
        ? service.descriptionKey()
        : "service." + service.key().toLowerCase(Locale.ROOT);
  }

  private static CountryView toView(CatalogRepository.CountryRow row) {
    return new CountryView(
        row.code(),
        row.name(),
        row.dialCode(),
        row.currency(),
        row.timezone(),
        row.languages(),
        row.paymentProvider(),
        row.emergencyNumbersJson());
  }

  // -------------------------------------------------------------------- views

  public record CountryView(
      String code,
      @JsonProperty("name") String name,
      @JsonProperty("dial_code") String dialCode,
      @JsonProperty("currency") String currency,
      @JsonProperty("timezone") String timezone,
      @JsonProperty("languages") List<String> languages,
      @JsonProperty("payment_provider") String paymentProvider,
      @JsonProperty("emergency_numbers") String emergencyNumbersJson) {}

  public record CategoryView(
      UUID id,
      String key,
      String name,
      String icon,
      @JsonProperty("sort_order") int sortOrder,
      @JsonProperty("requires_verification") boolean requiresVerification,
      @JsonProperty("is_regulated") boolean isRegulated,
      @JsonProperty("subcategories") List<SubcategoryView> subcategories) {}

  public record SubcategoryView(
      UUID id,
      String key,
      String name,
      @JsonProperty("sort_order") int sortOrder,
      @JsonProperty("services") List<ServiceView> services) {}

  public record ServiceView(
      UUID id, String key, String name, @JsonProperty("requires_onsite") boolean requiresOnsite) {}

  public record SkillView(
      UUID id, String key, String name, @JsonProperty("category_id") UUID categoryId) {}

  public record CityView(UUID id, String name, @JsonProperty("country_code") String countryCode) {}
}
