package com.popelry.platform.catalog.service;

import java.util.List;
import java.util.Map;

/**
 * The set of keys that actually exist, in the shape the AI platform's {@code CatalogView} expects.
 *
 * <p>Only keys cross this boundary, never UUIDs. The model proposes keys and the server resolves
 * them to rows afterwards, so a UUID in a prompt is a UUID the model can invent and we would have
 * no way to tell an invented one from a real one. Keys are unique, short, and checked against the
 * live catalog.
 *
 * @param categoryKeys active category keys
 * @param subcategoryKeys active subcategory keys
 * @param skillKeys active skill keys
 * @param regulatedCategoryKeys categories whose booking requires a verified expert
 * @param categoryRequiresVerification per-category verification requirement
 */
public record CatalogKeysView(
    List<String> categoryKeys,
    List<String> subcategoryKeys,
    List<String> skillKeys,
    List<String> regulatedCategoryKeys,
    Map<String, Boolean> categoryRequiresVerification) {

  public CatalogKeysView {
    categoryKeys = List.copyOf(categoryKeys);
    subcategoryKeys = List.copyOf(subcategoryKeys);
    skillKeys = List.copyOf(skillKeys);
    regulatedCategoryKeys = List.copyOf(regulatedCategoryKeys);
    categoryRequiresVerification = Map.copyOf(categoryRequiresVerification);
  }
}
