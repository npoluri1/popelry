package com.popelry.platform.catalog.api;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.popelry.platform.catalog.repository.CatalogRepository;
import com.popelry.platform.catalog.service.CatalogAdminService;
import com.popelry.platform.catalog.service.CatalogService;
import com.popelry.platform.common.web.ApiResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.UUID;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Catalogue administration.
 *
 * <p>Every method requires {@code catalog:write}. That authority is held by the country and global
 * administrator roles and by nobody else — including support, who can read the catalogue to help a
 * customer but must not be able to restructure it. Changing the taxonomy changes what the matching
 * engine can return for every customer in a market, so it is a configuration action with blast
 * radius, not a convenience.
 *
 * <p>Writes are {@code POST}/{@code PATCH} rather than a single "save the tree" endpoint. A tree
 * write is a lost-update race between two admins and makes an audit log entry meaningless ("the
 * catalogue changed"). One row per operation is slower to build a UI for and far easier to explain
 * afterwards.
 */
@RestController
@RequestMapping("/v1/admin/catalog")
@PreAuthorize("hasAuthority('catalog:write')")
public class AdminCatalogController {

  private final CatalogAdminService admin;
  private final CatalogService catalog;
  private final CatalogRepository repository;

  public AdminCatalogController(
      CatalogAdminService admin, CatalogService catalog, CatalogRepository repository) {
    this.admin = admin;
    this.catalog = catalog;
    this.repository = repository;
  }

  /**
   * The tree <em>including</em> inactive rows, so an admin can see and restore what was withdrawn.
   */
  @GetMapping("/tree")
  public ApiResponse<List<CatalogService.CategoryView>> tree(
      @RequestParam(required = false, defaultValue = "en") String locale) {
    return ApiResponse.ok(catalog.categoryTree(locale));
  }

  @GetMapping("/skills")
  public ApiResponse<List<CatalogService.SkillView>> skills(
      @RequestParam(required = false, defaultValue = "en") String locale) {
    return ApiResponse.ok(catalog.skills(locale));
  }

  // ---------------------------------------------------------------- categories

  @PostMapping("/categories")
  public ApiResponse<CreatedResource> createCategory(@Valid @RequestBody CategoryRequest request) {
    UUID id =
        admin.createCategory(
            request.key(),
            request.icon(),
            request.sortOrder() == null ? 0 : request.sortOrder(),
            Boolean.TRUE.equals(request.requiresVerification()),
            Boolean.TRUE.equals(request.isRegulated()),
            request.parentId());
    return ApiResponse.ok(new CreatedResource(id));
  }

  @PatchMapping("/categories/{id}")
  public ApiResponse<Void> updateCategory(
      @PathVariable UUID id, @RequestBody CategoryPatch request) {
    admin.updateCategory(
        id,
        request.icon(),
        request.sortOrder(),
        request.requiresVerification(),
        request.isRegulated(),
        request.isActive());
    return ApiResponse.ok(null);
  }

  // ------------------------------------------------------------- subcategories

  @PostMapping("/subcategories")
  public ApiResponse<CreatedResource> createSubcategory(
      @Valid @RequestBody SubcategoryRequest request) {
    UUID id =
        admin.createSubcategory(
            request.categoryId(),
            request.key(),
            request.sortOrder() == null ? 0 : request.sortOrder());
    return ApiResponse.ok(new CreatedResource(id));
  }

  @PatchMapping("/subcategories/{id}")
  public ApiResponse<Void> updateSubcategory(
      @PathVariable UUID id, @RequestBody SubcategoryPatch request) {
    admin.updateSubcategory(id, request.sortOrder(), request.isActive());
    return ApiResponse.ok(null);
  }

  // ------------------------------------------------------------------ services

  @PostMapping("/services")
  public ApiResponse<CreatedResource> createService(@Valid @RequestBody ServiceRequest request) {
    UUID id =
        admin.createService(
            request.subcategoryId(),
            request.key(),
            request.descriptionKey(),
            Boolean.TRUE.equals(request.requiresOnsite()));
    return ApiResponse.ok(new CreatedResource(id));
  }

  @PatchMapping("/services/{id}")
  public ApiResponse<Void> updateService(@PathVariable UUID id, @RequestBody ServicePatch request) {
    admin.updateService(id, request.descriptionKey(), request.requiresOnsite(), request.isActive());
    return ApiResponse.ok(null);
  }

  // -------------------------------------------------------------------- skills

  @PostMapping("/skills")
  public ApiResponse<CreatedResource> createSkill(@Valid @RequestBody SkillRequest request) {
    UUID id = admin.createSkill(request.key(), request.nameKey(), request.categoryId());
    return ApiResponse.ok(new CreatedResource(id));
  }

  @PatchMapping("/skills/{id}")
  public ApiResponse<Void> updateSkill(@PathVariable UUID id, @RequestBody SkillPatch request) {
    admin.updateSkill(id, request.nameKey(), request.categoryId(), request.isActive());
    return ApiResponse.ok(null);
  }

  // -------------------------------------------------------------- translations

  /**
   * Sets or replaces one translation.
   *
   * <p>{@code PUT}, not {@code POST}: the resource is identified by (key, language) and the
   * operation is idempotent — sending the same value twice is the same as sending it once. An admin
   * UI retrying after a flaky connection must not create a second row.
   */
  @PutMapping("/translations")
  public ApiResponse<Void> putTranslation(@Valid @RequestBody TranslationRequest request) {
    admin.putTranslation(request.key(), request.languageCode(), request.value());
    return ApiResponse.ok(null);
  }

  /**
   * The rows behind a key, so an admin can see coverage before editing it.
   *
   * <p>{@code {key:.+}} on the path variable: Spring's default pattern stops at the last dot, so
   * without it {@code category.ai_technology} arrives as {@code category.ai}. That truncation is
   * silent, and the endpoint returns an empty list that looks like "no translations yet".
   */
  @GetMapping("/translations/{key:.+}")
  public ApiResponse<List<TranslationRow>> translations(@PathVariable String key) {
    return ApiResponse.ok(
        repository.translationsForKey(key).stream()
            .map(row -> new TranslationRow(row.languageCode(), row.value(), row.version()))
            .toList());
  }

  // ------------------------------------------------------------------ payloads

  public record CreatedResource(UUID id) {}

  public record TranslationRow(
      @JsonProperty("language_code") String languageCode, String value, String version) {}

  public record CategoryRequest(
      @NotBlank @Size(max = 60) String key,
      @Size(max = 60) String icon,
      @JsonProperty("sort_order") Integer sortOrder,
      @JsonProperty("parent_id") UUID parentId,
      @JsonProperty("requires_verification") Boolean requiresVerification,
      @JsonProperty("is_regulated") Boolean isRegulated) {}

  public record CategoryPatch(
      @Size(max = 60) String icon,
      @JsonProperty("sort_order") Integer sortOrder,
      @JsonProperty("requires_verification") Boolean requiresVerification,
      @JsonProperty("is_regulated") Boolean isRegulated,
      @JsonProperty("is_active") Boolean isActive) {}

  public record SubcategoryRequest(
      @JsonProperty("category_id") UUID categoryId,
      @NotBlank @Size(max = 60) String key,
      @JsonProperty("sort_order") Integer sortOrder) {}

  public record SubcategoryPatch(
      @JsonProperty("sort_order") Integer sortOrder, @JsonProperty("is_active") Boolean isActive) {}

  public record ServiceRequest(
      @JsonProperty("subcategory_id") UUID subcategoryId,
      @NotBlank @Size(max = 60) String key,
      @JsonProperty("description_key") @Size(max = 200) String descriptionKey,
      @JsonProperty("requires_onsite") Boolean requiresOnsite) {}

  public record ServicePatch(
      @JsonProperty("description_key") @Size(max = 200) String descriptionKey,
      @JsonProperty("requires_onsite") Boolean requiresOnsite,
      @JsonProperty("is_active") Boolean isActive) {}

  public record SkillRequest(
      @NotBlank @Size(max = 60) String key,
      @JsonProperty("name_key") @Size(max = 200) String nameKey,
      @JsonProperty("category_id") UUID categoryId) {}

  public record SkillPatch(
      @JsonProperty("name_key") @Size(max = 200) String nameKey,
      @JsonProperty("category_id") UUID categoryId,
      @JsonProperty("is_active") Boolean isActive) {}

  public record TranslationRequest(
      @NotBlank @Size(max = 200) String key,
      @JsonProperty("language_code") @NotBlank String languageCode,
      @NotBlank String value) {}
}
