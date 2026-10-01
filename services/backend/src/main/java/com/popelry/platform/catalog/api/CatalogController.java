package com.popelry.platform.catalog.api;

import com.popelry.platform.catalog.service.CatalogService;
import com.popelry.platform.common.web.ApiResponse;
import java.util.List;
import java.util.Locale;
import org.springframework.http.HttpHeaders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Public catalogue reads.
 *
 * <p>Unauthenticated on purpose (see {@code SecurityConfig}). A visitor must be able to see what
 * kinds of help exist before being asked to register — the category tree <em>is</em> the product
 * description, and gating it behind a login is how a marketplace loses the traffic that was never
 * going to sign up blind.
 *
 * <p>Every response is the {@code {success, data, meta}} envelope from API_SPEC §1. The catalog is
 * cached aggressively by clients using the translation {@code version} column, so payload shape
 * stability matters more here than anywhere else in the API.
 */
@RestController
@RequestMapping("/v1/catalog")
public class CatalogController {

  private final CatalogService catalog;

  public CatalogController(CatalogService catalog) {
    this.catalog = catalog;
  }

  @GetMapping("/countries")
  public ApiResponse<List<CatalogService.CountryView>> countries() {
    return ApiResponse.ok(catalog.countries());
  }

  @GetMapping("/countries/{code}")
  public ApiResponse<CatalogService.CountryView> country(@PathVariable String code) {
    return ApiResponse.ok(catalog.country(code));
  }

  /**
   * The category tree.
   *
   * @param locale overrides the {@code Accept-Language} header; an unknown locale degrades to
   *     English rather than failing, because a browse page that 400s on an odd header is worse than
   *     one that shows English
   * @param country optional market scoping — currently only validated, since the taxonomy is shared
   *     across markets. It exists so the client can pass the market it is browsing and get a
   *     rejection for a market we do not serve, rather than a page that renders and then fails at
   *     booking.
   */
  @GetMapping("/categories")
  public ApiResponse<List<CatalogService.CategoryView>> categories(
      @RequestParam(required = false) String locale,
      @RequestParam(required = false) String country,
      @RequestHeader(value = HttpHeaders.ACCEPT_LANGUAGE, required = false) String acceptLanguage) {
    if (country != null && !country.isBlank()) {
      catalog.country(country);
    }
    return ApiResponse.ok(catalog.categoryTree(resolveLocale(locale, acceptLanguage)));
  }

  @GetMapping("/skills")
  public ApiResponse<List<CatalogService.SkillView>> skills(
      @RequestParam(required = false) String locale,
      @RequestHeader(value = HttpHeaders.ACCEPT_LANGUAGE, required = false) String acceptLanguage) {
    return ApiResponse.ok(catalog.skills(resolveLocale(locale, acceptLanguage)));
  }

  @GetMapping("/cities")
  public ApiResponse<List<CatalogService.CityView>> cities(
      @RequestParam("country") String country) {
    return ApiResponse.ok(catalog.cities(country.trim().toUpperCase(Locale.ROOT)));
  }

  /**
   * Picks the locale to translate into.
   *
   * <p>The explicit query parameter wins, then the first entry of {@code Accept-Language}. Only the
   * language subtag is taken: {@code hi-IN} and {@code hi} are the same catalogue, and treating
   * them as different would mean seeding every key twice per region.
   *
   * <p>Quality weights are ignored deliberately. Browsers send {@code Accept-Language:
   * en-GB,en;q=0.9} and picking the wrong one of two English variants changes nothing, while
   * parsing the full weighting grammar is a library-sized problem for a two-entry fallback chain.
   */
  private static String resolveLocale(String localeParam, String acceptLanguage) {
    if (localeParam != null && !localeParam.isBlank()) {
      return normalise(localeParam);
    }
    if (acceptLanguage != null && !acceptLanguage.isBlank()) {
      String first = acceptLanguage.split(",")[0].trim();
      if (!first.isEmpty() && !"*".equals(first)) {
        return normalise(first);
      }
    }
    return "en";
  }

  private static String normalise(String tag) {
    String value = tag.trim().replace('_', '-');
    int dash = value.indexOf('-');
    String language = dash > 0 ? value.substring(0, dash) : value;
    return language.toLowerCase(Locale.ROOT);
  }
}
