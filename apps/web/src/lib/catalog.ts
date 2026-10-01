/**
 * Catalogue client.
 *
 * The catalogue is served by the Java backend at `/v1/catalog/categories`, and
 * it is configuration: an administrator adds a category, a subcategory, a
 * service or a translation without a deployment. This module is what makes the
 * web app part of that story rather than a second, hard-coded copy of it.
 *
 * Three decisions worth stating, because each one is a trade-off:
 *
 * 1. **Parsing is separate from fetching.** `parseCategoryTree` is pure, so the
 *    contract is unit-tested on a machine with no backend running. The tests
 *    that fail when the two sides drift are the ones that do not need a service.
 *
 * 2. **Unreachable is not an error, it is a fallback.** If the API is down the
 *    page renders from `categories.ts` and says so. A blank category page is
 *    worse than a stale one: the visitor cannot tell "we have nobody for this"
 *    from "our server is broken", and the first is a reason to leave.
 *
 * 3. **The response is cached for a minute, per locale.** The catalogue changes
 *    when an administrator changes it, which is rare, and a browse page that
 *    hits the database on every request is a page that falls over under a
 *    marketing spike. Not `no-store`: that would make the cache useless and
 *    would be a silent performance regression nobody would attribute to here.
 */

import { CATEGORY_SEEDS, findCategory } from './categories';

const BACKEND_URL = process.env.BACKEND_URL ?? 'http://localhost:8080';
const CATALOG_REVALIDATE_SECONDS = 60;

/** The service tree beneath a subcategory: what is actually delivered and priced. */
export type CatalogServiceItem = {
  id: string;
  key: string;
  name: string;
  requiresOnsite: boolean;
};

export type CatalogSubcategory = {
  id: string;
  key: string;
  name: string;
  services: CatalogServiceItem[];
};

export type CatalogCategory = {
  id: string;
  key: string;
  name: string;
  icon: string | null;
  requiresVerification: boolean;
  isRegulated: boolean;
  subcategories: CatalogSubcategory[];
  /** True when this row came from the seed rather than the API. Shown to the visitor. */
  fromSeed: boolean;
};

/** Where a page's catalogue came from. The UI states this rather than implying freshness. */
export type CatalogSource = 'api' | 'seed';

export type CatalogResult = {
  categories: readonly CatalogCategory[];
  source: CatalogSource;
};

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const asString = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;

const asBoolean = (value: unknown, fallback = false): boolean =>
  typeof value === 'boolean' ? value : fallback;

/**
 * Parses the envelope from `GET /v1/catalog/categories`.
 *
 * Tolerant by design. A category missing an id or a key is dropped rather than
 * throwing, because one malformed row must not take down an entire browse page;
 * an unparseable response is handled one level up by falling back to the seed,
 * which is a visible degradation rather than a blank screen.
 */
export function parseCategoryTree(payload: unknown): CatalogCategory[] {
  const data = asRecord(payload)['data'];
  if (!Array.isArray(data)) return [];

  const categories: CatalogCategory[] = [];

  for (const entry of data) {
    const row = asRecord(entry);
    const key = asString(row['key']);
    const id = asString(row['id']);
    // A category without a key cannot be linked to, and one without an id cannot
    // be referenced by its children. Both are structural defects, not values.
    if (key.length === 0 || id.length === 0) continue;

    const subcategories = Array.isArray(row['subcategories'])
      ? row['subcategories']
          .map((subEntry) => {
            const sub = asRecord(subEntry);
            const subKey = asString(sub['key']);
            const subId = asString(sub['id']);
            if (subKey.length === 0 || subId.length === 0) return null;

            const services = Array.isArray(sub['services'])
              ? sub['services']
                  .map((serviceEntry) => {
                    const service = asRecord(serviceEntry);
                    const serviceKey = asString(service['key']);
                    const serviceId = asString(service['id']);
                    if (serviceKey.length === 0 || serviceId.length === 0) return null;
                    return {
                      id: serviceId,
                      key: serviceKey,
                      name: asString(service['name'], serviceKey),
                      requiresOnsite: asBoolean(service['requires_onsite']),
                    };
                  })
                  .filter((service): service is CatalogServiceItem => service !== null)
              : [];

            return {
              id: subId,
              key: subKey,
              name: asString(sub['name'], subKey),
              services,
            };
          })
          .filter((sub): sub is CatalogSubcategory => sub !== null)
      : [];

    categories.push({
      id,
      key,
      // Falling back to the key rather than an empty string: a category with no
      // translation is a missing translation, and showing the key makes that
      // visible instead of rendering a nameless card.
      name: asString(row['name'], key),
      icon: typeof row['icon'] === 'string' ? row['icon'] : null,
      requiresVerification: asBoolean(row['requires_verification']),
      isRegulated: asBoolean(row['is_regulated']),
      subcategories,
      fromSeed: false,
    });
  }

  return categories;
}

/** The seed, in the same shape, so a caller never has to branch on which it got. */
export function seedCategories(): CatalogCategory[] {
  return CATEGORY_SEEDS.map((seed) => ({
    id: `seed:${seed.key}`,
    key: seed.key,
    name: seed.title,
    icon: null,
    requiresVerification: true,
    isRegulated: false,
    subcategories: [],
    fromSeed: true,
  }));
}

/**
 * The category tree, from the API when it answers and from the seed when it does not.
 *
 * Never throws. A read path on a public page that can throw is a 500 for a
 * visitor who did nothing wrong, and `generateStaticParams` already commits this
 * app to rendering without a database at build time — the same tolerance is
 * needed at request time for the same reason.
 */
export async function fetchCategoryTree(locale: string): Promise<CatalogResult> {
  try {
    const response = await fetch(
      `${BACKEND_URL}/v1/catalog/categories?locale=${encodeURIComponent(locale)}`,
      {
        headers: { accept: 'application/json' },
        next: { revalidate: CATALOG_REVALIDATE_SECONDS },
      },
    );

    if (!response.ok) {
      // A 4xx here is a bug in this client (a bad locale, a moved route), not a
      // service outage, and it is worth a log line rather than silence.
      console.warn(`[catalog] backend returned ${response.status} for locale ${locale}`);
      return { categories: seedCategories(), source: 'seed' };
    }

    const parsed = parseCategoryTree(await response.json());
    if (parsed.length === 0) {
      return { categories: seedCategories(), source: 'seed' };
    }
    return { categories: parsed, source: 'api' };
  } catch (cause) {
    // Connection refused or a timeout. Expected when the backend is not running,
    // which is the normal state of a front-end-only checkout.
    console.warn('[catalog] backend unreachable, using the seed catalogue', cause);
    return { categories: seedCategories(), source: 'seed' };
  }
}

/**
 * A category's title and description, whichever source is available.
 *
 * The API supplies the localised name; the seed supplies the marketing
 * description, which is editorial copy rather than catalogue data and belongs in
 * the repository. When the API is reachable both are used, and the seed is not a
 * fallback for the name — a category that exists only in the database still
 * renders, which is the whole point of admin-configurable categories.
 */
export function describeCategory(
  category: CatalogCategory,
  locale: string,
): { title: string; description: string } {
  const seed = findCategory(category.key);
  const description =
    seed?.description ??
    `Verified experts in ${category.name}, in your language, at the time you choose.`;

  // `locale` is accepted so the signature does not change when editorial copy
  // becomes translated; today the description is English-only in both sources.
  void locale;

  return { title: category.name || (seed?.title ?? category.key), description };
}
