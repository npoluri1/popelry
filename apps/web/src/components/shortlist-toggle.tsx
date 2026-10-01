'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';

import { asLocale } from '@/i18n/routing';
import { formatMoney, marketFor } from '@/lib/market';
import { SHORTLIST_LIMIT, isShortlisted, type ShortlistEntry } from '@/lib/shortlist';
import { StarIcon } from './icons';
import { useShortlistState } from './shortlist-context';

/**
 * The shortlist control, on a card.
 *
 * `entry` is assembled by the caller from whatever shape the card had — a
 * `RankedExpert` from intake or an `ExpertSeed` from the directory — because the
 * shortlist stores one shape and the two cards do not share one. Doing the
 * conversion at the call site keeps `lib/shortlist.ts` free of any knowledge of
 * either card, and free of the two field-naming schemes the contract uses.
 */
export function ShortlistToggle({ entry }: { entry: ShortlistEntry }) {
  const t = useTranslations('shortlist');
  const { entries, ready, toggle, rejected, clearRejection } = useShortlistState();

  const on = isShortlisted(entries, entry.id);
  const full = !on && entries.length >= SHORTLIST_LIMIT;

  return (
    <span className="shortlist-control">
      <button
        type="button"
        className={`shortlist-toggle${on ? ' shortlist-toggle--on' : ''}`}
        // Never `disabled` when full. A disabled control cannot explain itself: the
        // browser swallows the click, no notice is rendered, and the customer is
        // left with a button that looks broken. Tapping it instead produces the
        // `full` notice, which is the only way to say "remove one to add another"
        // in a way a person actually reads.
        //
        // `!ready` is the one case that stays disabled — before storage is read the
        // list may be non-empty, and answering a tap against an empty list would
        // silently drop the expert the customer just picked.
        disabled={!ready}
        aria-pressed={on}
        title={entry.name}
        onClick={() => {
          if (rejected) clearRejection();
          toggle(entry);
        }}
      >
        {on ? <StarIcon size={13} /> : <span aria-hidden="true">☆</span>}
        {on ? t('added') : t('add')}
      </button>

      {/* Shown when the list is full, not only after a refused tap. A customer
          looking at a fourth expert deserves to know the limit before they commit
          a tap to finding out, and the notice costs nothing when ignored. */}
      {full && (
        <span className="shortlist-notice" role="status">
          {t('full')}
        </span>
      )}
    </span>
  );
}

/**
 * Builds a shortlist entry from an `ExpertSeed`.
 *
 * The seed shape has no rank — a directory is a listing, not a ranking — so
 * `rank` is 0 and the compare table shows the order as given. The ranking
 * reasons survive only where a ranking actually happened, the intake path;
 * inventing plausible reasons for a directory row would be a lie about why the
 * expert is on the page at all.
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
  market: 'IN' | 'SG',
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
 *
 * `rank` is not carried per entry even though the list preserves order, because
 * the compare table's first column is "why them" and a rank is not a reason. The
 * insertion order already reflects the server's ranking, which is the fact worth
 * showing, and adding a rank column would imply the client re-computed positions.
 */
export function entryFromRanked(expert: {
  expert_id: string;
  name: string;
  headline: string;
  rating_avg: number;
  rating_count: number;
  price_per_minute_minor: number | null;
  currency: string | null;
  available_now: boolean;
  reasons: string[];
}): ShortlistEntry {
  return {
    id: expert.expert_id,
    name: expert.name,
    headline: expert.headline,
    // A rating with no reviews behind it is not a rating. Showing 0.0 for an
    // expert with zero sessions is a different fact from "no rating yet", and
    // the compare table has one column for both.
    rating: expert.rating_count > 0 ? expert.rating_avg : null,
    pricePerMinuteMinor: expert.price_per_minute_minor,
    currency: expert.currency,
    availableNow: expert.available_now,
    rank: 0,
    reasons: expert.reasons,
  };
}

/** Formats a rate, or says plainly that there is none. */
export function formatRate(entry: ShortlistEntry, t: (key: string) => string): string {
  if (entry.pricePerMinuteMinor === null) return t('unknown');
  const market = marketFor(entry.currency === 'SGD' ? 'SG' : 'IN');
  return `${formatMoney(entry.pricePerMinuteMinor, market)} ${t('rate')}`;
}

/**
 * A "2 of 3 shortlisted" link, for the page header.
 *
 * Renders nothing at all until storage has been read and the list is non-empty.
 * Two reasons, and the second is the one that matters: a permanent empty badge is a
 * control most visitors can never use, and a count that appears a frame after
 * hydration shifts the header's layout for every page on the site. The shortlist is
 * invisible until it is real.
 */
export function ShortlistCount() {
  const t = useTranslations('shortlist');
  const locale = asLocale(useLocale());
  const { entries, ready } = useShortlistState();

  if (!ready || entries.length === 0) return null;

  return (
    <span className="shortlist-bar">
      {t('limit', { count: entries.length })}
      <Link className="btn btn--ghost" href={`/${locale}/shortlist` as Route}>
        {t('compare')}
      </Link>
    </span>
  );
}
