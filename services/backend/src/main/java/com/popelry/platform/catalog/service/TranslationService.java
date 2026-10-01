package com.popelry.platform.catalog.service;

import com.popelry.platform.catalog.repository.CatalogRepository;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.stereotype.Service;

/**
 * The translation key store.
 *
 * <p>Nothing in the application stores a display string. A row holds {@code
 * category.ai_technology}, and this resolves it per request. The alternative — an English name in
 * the table — is a schema that silently assumes one language, and retrofitting it means a migration
 * over every table plus a rewrite of every read.
 *
 * <p>The fallback chain is <b>requested locale → English → a humanised key</b>. The last step
 * matters: showing {@code category.ai_technology} to a customer is worse than showing "Ai
 * Technology", because a raw key reads as a bug rather than as a missing translation.
 */
@Service
public class TranslationService {

  /** The language every chain ends at, because it is the one that is guaranteed to be filled in. */
  private static final String FALLBACK_LANGUAGE = "en";

  private final CatalogRepository catalog;

  public TranslationService(CatalogRepository catalog) {
    this.catalog = catalog;
  }

  /** One key, or its humanised form when no translation exists. */
  public String resolve(String key, String locale) {
    return resolveAll(List.of(key), locale).get(key);
  }

  /**
   * Resolves a batch, querying once per language in the chain rather than once per key.
   *
   * <p>The batch is what keeps a category tree at two queries instead of two hundred: for each
   * language, fetch every key that is still unresolved, then stop early once nothing is missing.
   */
  public Map<String, String> resolveAll(Collection<String> keys, String locale) {
    if (keys == null || keys.isEmpty()) {
      return Map.of();
    }

    Map<String, String> resolved = new LinkedHashMap<>();
    Collection<String> missing = new LinkedHashSet<>(keys);

    for (String language : fallbackChain(locale)) {
      if (missing.isEmpty()) {
        break;
      }
      Map<String, String> found = catalog.translations(missing, language);
      found.forEach(
          (key, value) -> {
            if (value != null && !value.isBlank()) {
              resolved.putIfAbsent(key, value);
            }
          });
      missing.removeIf(resolved::containsKey);
    }

    // Nothing matched anywhere: return the key humanised rather than raw.
    for (String key : keys) {
      resolved.putIfAbsent(key, humanise(key));
    }
    return resolved;
  }

  /**
   * The order to try languages in, most specific first.
   *
   * <p>Pure and static so the ordering can be tested without a database — it is the part that
   * silently breaks when someone "simplifies" it.
   *
   * <p>Region tags are collapsed to their language here rather than by each caller. {@code hi-IN}
   * is what a browser actually sends, and it is the same catalogue as {@code hi}; treating them as
   * different languages would return English for the most common request shape there is, which
   * looks like "translations are broken" rather than "the tag had a region on it".
   */
  public static List<String> fallbackChain(String locale) {
    List<String> chain = new ArrayList<>(2);
    if (locale != null && !locale.isBlank()) {
      String tag = locale.trim().replace('_', '-').toLowerCase(Locale.ROOT);
      int dash = tag.indexOf('-');
      chain.add(dash > 0 ? tag.substring(0, dash) : tag);
    }
    if (!chain.contains(FALLBACK_LANGUAGE)) {
      chain.add(FALLBACK_LANGUAGE);
    }
    return chain;
  }

  /**
   * Turns {@code category.ai_technology} into {@code Ai Technology}.
   *
   * <p>Last resort only. It drops the namespace, replaces separators with spaces, and capitalises
   * words. It is deliberately English-shaped, because it exists for the case where even English is
   * missing and something readable beats a dotted key.
   */
  static String humanise(String key) {
    if (key == null || key.isBlank()) {
      return "";
    }
    int lastDot = key.lastIndexOf('.');
    String leaf = lastDot >= 0 ? key.substring(lastDot + 1) : key;
    String spaced = leaf.replace('_', ' ').replace('-', ' ').trim();
    StringBuilder titleCased = new StringBuilder(spaced.length());
    for (String word : spaced.split("\\s+")) {
      if (word.isEmpty()) {
        continue;
      }
      if (!titleCased.isEmpty()) {
        titleCased.append(' ');
      }
      titleCased.append(Character.toUpperCase(word.charAt(0)));
      if (word.length() > 1) {
        titleCased.append(word.substring(1).toLowerCase(Locale.ROOT));
      }
    }
    return titleCased.toString();
  }
}
