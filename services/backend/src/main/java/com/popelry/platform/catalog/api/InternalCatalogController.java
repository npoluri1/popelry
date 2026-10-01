package com.popelry.platform.catalog.api;

import com.popelry.platform.catalog.service.CatalogKeysService;
import com.popelry.platform.catalog.service.CatalogKeysView;
import java.util.Optional;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Read-only catalog endpoint for the AI platform.
 *
 * <p>This is the authoritative answer to "what categories exist". The AI platform caches it for a
 * few minutes and injects the keys into the intake prompt, so without it the model classifies
 * against its own memory of the catalogue, which is the failure mode server-side revalidation
 * exists to catch after the fact instead of preventing.
 *
 * <p>Not mounted under {@code /api} and not documented in the public OpenAPI contract: it is
 * service-to-service, has no customer-facing representation, and its response shape is a cache
 * payload rather than a domain resource. The AI platform's {@code CatalogView} is the consumer that
 * defines it.
 */
@RestController
@RequestMapping("/internal/catalog")
public class InternalCatalogController {

  /**
   * Services permitted to read the catalog.
   *
   * <p>Deliberately a closed set rather than "any caller with a non-empty header". An allow-list is
   * the part that matters; the header is an identifier, and an identifier nobody checks is worse
   * than no identifier because it reads like a control. The real boundary is the network and the
   * security filter chain — this narrows an already-restricted path.
   */
  private static final Set<String> ALLOWED_CALLERS = Set.of("ai-platform");

  private final CatalogKeysService catalog;

  public InternalCatalogController(CatalogKeysService catalog) {
    this.catalog = catalog;
  }

  /**
   * Returns every active catalog key.
   *
   * <p>Only ever adds keys. The AI platform cannot extend the catalog through this endpoint, so a
   * compromised or buggy caller cannot widen the model's vocabulary into accepting categories that
   * do not exist.
   *
   * @param country optional ISO country code to scope the vocabulary to
   * @param caller must name an allowed internal service
   */
  @GetMapping("/keys")
  public ResponseEntity<CatalogKeysView> keys(
      @RequestParam(required = false) String country,
      @RequestHeader(value = "X-Internal-Call", required = false) String caller) {
    if (caller == null || !ALLOWED_CALLERS.contains(caller)) {
      return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
    }
    return ResponseEntity.ok(catalog.load(Optional.ofNullable(country)));
  }
}
