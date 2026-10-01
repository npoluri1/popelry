import type { ShortlistEntry } from '../lib/shortlist';
import type { RankedExpert } from '../api';

/**
 * Shortlist entry builders, mirroring `apps/web/src/components/shortlist-toggle.tsx`.
 *
 * The shortlist stores one shape; the two cards do not share one, so the
 * conversion happens here, at the call site, and `lib/shortlist.ts` stays free of
 * any knowledge of either card or the contract's field-naming schemes.
 */

/**
 * Builds an entry from an `ExpertSeed`.
 *
 * The seed shape has no rank — a directory is a listing, not a ranking — so `rank`
 * is 0 and the reasons are empty rather than invented.
 */
export function entryFromSeed(
  expert: {
    id: string;
    name: string;
    headline: string;
    rating: number;
    rates: Record<string, number>;
    availableNow: boolean;
  },
  market: 'IN' | 'SG' = 'IN',
): ShortlistEntry {
  const rate = expert.rates[market] ?? 0;
  return {
    id: expert.id,
    name: expert.name,
    headline: expert.headline,
    rating: expert.rating > 0 ? expert.rating : null,
    pricePerMinuteMinor: rate > 0 ? rate : null,
    currency: rate > 0 ? (market === 'SG' ? 'SGD' : 'INR') : null,
    availableNow: expert.availableNow,
    rank: 0,
    reasons: [],
  };
}

/**
 * The same, from a ranked intake result, keeping the reasons.
 */
export function entryFromRanked(expert: RankedExpert): ShortlistEntry {
  return {
    id: expert.expertId,
    name: expert.name,
    headline: expert.headline,
    rating: expert.ratingCount > 0 ? expert.ratingAvg : null,
    pricePerMinuteMinor: expert.pricePerMinuteMinor,
    currency: expert.currency,
    availableNow: expert.availableNow,
    rank: 0,
    reasons: expert.reasons,
  };
}