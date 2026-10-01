package com.popelry.platform.catalog.service;

import com.popelry.platform.catalog.repository.CatalogRepository;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The write side of the catalogue.
 *
 * <p>Stage 2's exit gate is "a category is added via admin with no code change". That only holds if
 * this class is the <em>only</em> way the taxonomy changes — the moment one category is inserted by
 * hand during a release, the claim is false and nobody notices until the next one.
 *
 * <p>Three rules are enforced here rather than in the database, because the database can express
 * them but cannot explain them:
 *
 * <ol>
 *   <li><b>Keys are machine identifiers.</b> Uppercase, digits and underscores only. They are
 *       referenced by translation keys, the AI platform's vocabulary, and expert records, so a key
 *       with a space in it is a broken translation lookup three pages later.
 *   <li><b>A parent must exist.</b> The foreign key would catch this, but it would report it as a
 *       constraint violation; naming the missing parent is the difference between an admin fixing
 *       it and an admin filing a bug.
 *   <li><b>Duplicates are a conflict, not a server error.</b> {@code DUPLICATE_REQUEST} (409) is a
 *       valid outcome an admin UI handles by showing "that key already exists".
 * </ol>
 */
@Service
public class CatalogAdminService {

  /**
   * Taxonomy keys are for machines, not people. Uppercase so they cannot be confused with a display
   * string, and the length cap matches the column.
   */
  private static final Pattern KEY_PATTERN = Pattern.compile("^[A-Z][A-Z0-9_]{1,58}$");

  /**
   * A service key is lowercase because it is also a translation-key segment: {@code service.<key>}
   * is derived when {@code description_key} is absent, and translation keys are lowercase by
   * convention throughout the seed data.
   */
  private static final Pattern SERVICE_KEY_PATTERN = Pattern.compile("^[a-z][a-z0-9_]{1,58}$");

  /** Translation keys are dotted namespaces: {@code category.ai_technology}. */
  private static final Pattern TRANSLATION_KEY_PATTERN =
      Pattern.compile("^[a-z][a-z0-9_]*(\\.[a-z0-9_]+)*$");

  private final CatalogRepository catalog;

  public CatalogAdminService(CatalogRepository catalog) {
    this.catalog = catalog;
  }

  // ---------------------------------------------------------------- categories

  @Transactional
  public UUID createCategory(
      String key,
      String icon,
      int sortOrder,
      boolean requiresVerification,
      boolean isRegulated,
      UUID parentId) {
    String normalisedKey = requireKey(key, KEY_PATTERN, "category");
    if (parentId != null) {
      requireCategory(parentId);
    }
    try {
      return catalog.insertCategory(
          normalisedKey, icon, sortOrder, requiresVerification, isRegulated, parentId);
    } catch (DataIntegrityViolationException duplicate) {
      throw duplicate(
          "A category with key " + normalisedKey + " already exists", "key", normalisedKey);
    }
  }

  @Transactional
  public void updateCategory(
      UUID id,
      String icon,
      Integer sortOrder,
      Boolean requiresVerification,
      Boolean isRegulated,
      Boolean isActive) {
    requireCategory(id);
    if (catalog.updateCategory(id, icon, sortOrder, requiresVerification, isRegulated, isActive)
        == 0) {
      throw notFound("category", id);
    }
  }

  // ------------------------------------------------------------- subcategories

  @Transactional
  public UUID createSubcategory(UUID categoryId, String key, int sortOrder) {
    requireCategory(categoryId);
    String normalisedKey = requireKey(key, KEY_PATTERN, "subcategory");
    try {
      return catalog.insertSubcategory(categoryId, normalisedKey, sortOrder);
    } catch (DataIntegrityViolationException duplicate) {
      throw duplicate(
          "Subcategory " + normalisedKey + " already exists in that category",
          "key",
          normalisedKey);
    }
  }

  @Transactional
  public void updateSubcategory(UUID id, Integer sortOrder, Boolean isActive) {
    if (catalog.subcategory(id).isEmpty()) {
      throw notFound("subcategory", id);
    }
    catalog.updateSubcategory(id, sortOrder, isActive);
  }

  // ------------------------------------------------------------------ services

  @Transactional
  public UUID createService(
      UUID subcategoryId, String key, String descriptionKey, boolean requiresOnsite) {
    if (catalog.subcategory(subcategoryId).isEmpty()) {
      throw notFound("subcategory", subcategoryId);
    }
    String normalisedKey = requireKey(key, SERVICE_KEY_PATTERN, "service");
    try {
      return catalog.insertService(subcategoryId, normalisedKey, descriptionKey, requiresOnsite);
    } catch (DataIntegrityViolationException duplicate) {
      throw duplicate(
          "Service " + normalisedKey + " already exists in that subcategory", "key", normalisedKey);
    }
  }

  @Transactional
  public void updateService(
      UUID id, String descriptionKey, Boolean requiresOnsite, Boolean isActive) {
    if (catalog.service(id).isEmpty()) {
      throw notFound("service", id);
    }
    catalog.updateService(id, descriptionKey, requiresOnsite, isActive);
  }

  // -------------------------------------------------------------------- skills

  @Transactional
  public UUID createSkill(String key, String nameKey, UUID categoryId) {
    if (categoryId != null) {
      requireCategory(categoryId);
    }
    String normalisedKey = requireKey(key, SERVICE_KEY_PATTERN, "skill");
    String normalisedNameKey =
        nameKey == null || nameKey.isBlank() ? "skill." + normalisedKey : nameKey.trim();
    try {
      return catalog.insertSkill(normalisedKey, normalisedNameKey, categoryId);
    } catch (DataIntegrityViolationException duplicate) {
      throw duplicate(
          "A skill with key " + normalisedKey + " already exists", "key", normalisedKey);
    }
  }

  @Transactional
  public void updateSkill(UUID id, String nameKey, UUID categoryId, Boolean isActive) {
    if (catalog.skill(id).isEmpty()) {
      throw notFound("skill", id);
    }
    if (categoryId != null) {
      requireCategory(categoryId);
    }
    catalog.updateSkill(id, nameKey, categoryId, isActive);
  }

  // -------------------------------------------------------------- translations

  /**
   * Sets one translation value.
   *
   * <p>Rejects a language that is not configured. Accepting it would create a row that the fallback
   * chain never reaches and no client ever asks for — a silent no-op that reads as success, which
   * is exactly the failure mode this project keeps finding and removing.
   *
   * <p>An empty value is rejected too. A blank translation is worse than a missing one: the
   * fallback chain treats it as absent, so it looks like the translation was never saved.
   */
  @Transactional
  public void putTranslation(String key, String languageCode, String value) {
    if (key == null || !TRANSLATION_KEY_PATTERN.matcher(key).matches()) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "A translation key looks like category.ai_technology — lowercase, dot-separated",
          Map.of("key", String.valueOf(key)));
    }
    if (value == null || value.isBlank()) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "A translation value cannot be empty; delete the row instead",
          Map.of("key", key));
    }
    String language = languageCode == null ? "" : languageCode.trim().toLowerCase(Locale.ROOT);
    if (!catalog.languageExists(language)) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          language + " is not an active language",
          Map.of("language_code", language));
    }
    catalog.upsertTranslation(key, language, value.trim());
  }

  // ------------------------------------------------------------------- helpers

  private String requireKey(String key, Pattern pattern, String what) {
    String trimmed = key == null ? "" : key.trim();
    if (!pattern.matcher(trimmed).matches()) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "A "
              + what
              + " key is a machine identifier: "
              + (pattern == KEY_PATTERN
                  ? "UPPERCASE_WITH_UNDERSCORES"
                  : "lowercase_with_underscores"),
          Map.of("key", trimmed));
    }
    return trimmed;
  }

  private void requireCategory(UUID id) {
    if (catalog.category(id).isEmpty()) {
      throw notFound("category", id);
    }
  }

  private static BusinessRuleException notFound(String what, Object id) {
    return new BusinessRuleException(ErrorCode.NOT_FOUND, "No such " + what, Map.of(what, id));
  }

  private static BusinessRuleException duplicate(String message, String field, String value) {
    return new BusinessRuleException(ErrorCode.DUPLICATE_REQUEST, message, Map.of(field, value));
  }
}
