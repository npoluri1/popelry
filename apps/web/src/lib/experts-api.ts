/**
 * Expert directory client.
 *
 * The authoritative supply is the `experts` table, served at `GET /v1/experts`.
 * This module is what the browse surfaces read, which is what makes Stage 2's
 * visible rather than merely stored: a seeded expert with skills, languages,
 * prices and an approved verification shows up here, and one who has not
 * completed a profile does not.
 *
 * Two things are worth stating because they are decisions, not plumbing:
 *
 * 1. **Parsing is pure.** `parseExpertPage` is unit-tested with no backend
 *    running, so the contract that breaks when the two sides drift is checked in
 *    CI rather than noticed in production.
 *
 * 2. **The seed is still here, and it is labelled.** When the API does not
 *    answer, the page renders `lib/experts.ts` and says so. Deleting the fallback
 *    now would be premature: a front-end-only checkout has no database, and an
 *    empty "experts" section reads as "we have no supply", which is a worse lie
 *    than a visibly stale one.
 */

import { availableExperts, type ExpertSeed } from './experts';
import type { MarketCode } from './market';

const BACKEND_URL = process.env.BACKEND_URL ?? 'http://localhost:8080';
const EXPERTS_REVALIDATE_SECONDS = 60;

/** Where a page's expert list came from. The UI states this rather than implying freshness. */
export type ExpertSource = 'api' | 'seed';

export type ExpertListResult = {
  experts: readonly ExpertSeed[];
  source: ExpertSource;
};

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const asString = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;

const asNumber = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

/**
 * One expert from the search endpoint, as `ExpertSeed`.
 *
 * `identityVerified` and `qualificationVerified` are set rather than parsed, and
 * that is accurate rather than optimistic: the search query filters on `status =
 * 'ACTIVE'`, `verification_status = 'VERIFIED'` and a non-null
 * `profile_published_at`, and publication is refused unless the expert's
 * verification claims are approved. An expert appearing in this list has passed
 * both by construction, so there is no unverified row for this to mislabel.
 */
function toSeed(row: Record<string, unknown>): ExpertSeed | null {
  const id = asString(row['expert_id']);
  if (id.length === 0) return null;

  const name = asString(row['name']);
  const currency = asString(row['currency'], 'INR');
  const pricePerMinute = asNumber(row['price_per_minute_minor']);

  // `rates` is keyed by market in the seed shape. The API prices in one
  // currency per expert, so only that market gets a real number; the other is
  // set to zero, which the card renders as the local format of nothing rather
  // than as a second, invented price.
  const rates: Record<MarketCode, number> =
    currency === 'SGD' ? { IN: 0, SG: pricePerMinute } : { IN: pricePerMinute, SG: 0 };

  // The backend reports these two as percentages (0-100); the card multiplies by
  // 100 to print them. Dividing here is not cosmetic: skipping it rendered a
  // 96% response rate as 9600%, which is the kind of unit mismatch that looks
  // like a design bug and is really a missing conversion.
  const responseRate = asNumber(row['response_rate']) / 100;
  const repeatRate = asNumber(row['repeat_customer_rate']) / 100;

  return {
    id,
    name: name.length > 0 ? name : 'Expert',
    headline: asString(row['headline']),
    skills: Array.isArray(row['skills'])
      ? row['skills'].flatMap((entry) => {
          const skill = asRecord(entry);
          const key = asString(skill['key']);
          return key.length > 0 ? [key] : [];
        })
      : [],
    languages: Array.isArray(row['languages'])
      ? row['languages'].flatMap((entry) => (typeof entry === 'string' ? [entry] : []))
      : [],
    rating: asNumber(row['rating_avg']),
    sessions: asNumber(row['completed_consultations']),
    repeatRate,
    availableNow: row['available_now'] === true,
    trust: {
      identityVerified: true,
      qualificationVerified: true,
      responseRate,
    },
    rates,
  };
}

/** Parses the `SearchPage` envelope: `{ success, data: { experts: [...] } }`. */
export function parseExpertPage(payload: unknown): ExpertSeed[] {
  const data = asRecord(asRecord(payload)['data']);
  const rows = data['experts'];
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row) => {
    const seed = toSeed(asRecord(row));
    return seed === null ? [] : [seed];
  });
}

/**
 * The seed in the same shape, so a caller never branches on which it got.
 *
 * Delegates to `availableExperts` rather than repeating the ordering. The
 * fallback list and the seed list must not be ordered differently, or the page
 * changes character depending on whether the backend answered — and two copies
 * of a sort is how that happens.
 */
export function seedExpertList(limit: number): ExpertSeed[] {
  return [...availableExperts(limit)];
}

/**
 * Experts for a browse surface.
 *
 * Never throws: a read path on a public page that can throw is a 500 for a
 * visitor who did nothing wrong. A bad category key is a 404 upstream and the
 * seed is returned, which is the honest degradation — the page still says what
 * it came from.
 *
 * ## Filters
 *
 * `minRating`, `priceMaxMinor` and `offset` were in the contract from Stage 2 and
 * are wired here now, because the expert directory needs them to be a directory
 * rather than a list of six: a customer who has decided their budget is ₹1,500 a
 * minute should not have to scroll past a ₹2,600 one to discover it is filtered.
 *
 * `minRating` and `priceMaxMinor` are *query parameters only*. They never
 * re-sort and never filter the returned rows on this side — the backend decides
 * who qualifies, exactly as it decides who is available. A client-side filter
 * applied on top would be a second opinion about supply, and the whole point of
 * rule 1 is that there is only one.
 *
 * `offset` paginates rather than filters, so the seed fallback is only used when
 * the first page fails; on a later page an upstream failure returns an empty list
 * rather than page one wearing page two's URL.
 */
export async function fetchExperts(options: {
  countryCode: string;
  /** Category key, which is what a category URL carries. */
  category?: string;
  availableNow?: boolean;
  language?: string;
  /** Minimum average rating. Sent upstream; never applied here. */
  minRating?: number;
  /** Maximum per-minute price in minor units. Sent upstream; never applied here. */
  priceMaxMinor?: number;
  offset?: number;
  limit?: number;
  locale?: string;
}): Promise<ExpertListResult> {
  const {
    countryCode,
    category,
    availableNow,
    language,
    minRating,
    priceMaxMinor,
    offset = 0,
    limit = 6,
    locale = 'en',
  } = options;

  const params = new URLSearchParams({ country_code: countryCode, limit: String(limit) });
  if (category !== undefined) params.set('category', category);
  if (language !== undefined) params.set('language', language);
  if (availableNow === true) params.set('available_now', 'true');
  if (typeof minRating === 'number' && Number.isFinite(minRating)) {
    params.set('min_rating', String(minRating));
  }
  if (typeof priceMaxMinor === 'number' && Number.isFinite(priceMaxMinor)) {
    params.set('price_max_minor', String(Math.trunc(priceMaxMinor)));
  }
  if (offset > 0) params.set('offset', String(Math.trunc(offset)));
  if (locale.length > 0) params.set('locale', locale);

  const firstPage = offset === 0;

  try {
    const response = await fetch(`${BACKEND_URL}/v1/experts?${params.toString()}`, {
      headers: { accept: 'application/json' },
      next: { revalidate: EXPERTS_REVALIDATE_SECONDS },
    });

    if (!response.ok) {
      console.warn(`[experts] backend returned ${response.status} for category ${category ?? '*'}`);
      return { experts: firstPage ? seedExpertList(limit) : [], source: 'seed' };
    }

    const parsed = parseExpertPage(await response.json());
    // An empty result from a successful response is a real answer — "nobody
    // matches these filters" — and the honest one to show. Falling back to the
    // seed here would put six experts on screen who demonstrably do not match the
    // filter the customer just applied, which is a lie about supply, and it is
    // the one place a fallback would be actively harmful rather than merely
    // stale. The seed is for a request that failed, not for a request that
    // succeeded with nothing in it.
    return { experts: parsed, source: 'api' };
  } catch (cause) {
    console.warn('[experts] backend unreachable, using the seed list', cause);
    return { experts: firstPage ? seedExpertList(limit) : [], source: 'seed' };
  }
}
