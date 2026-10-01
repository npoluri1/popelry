'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';

/**
 * Directory filters.
 *
 * A form that navigates rather than one that filters in place. That is the whole
 * design decision: the backend owns the filtering, so the only way to see its
 * answer is to make a request, which means a URL. Keeping the filter state in the
 * URL also means a filtered directory is a shareable link, survives a refresh, and
 * works with the back button — none of which is true of a `useState` filter, and
 * all of which a customer comparing a price ceiling across two devices would
 * reasonably expect.
 *
 * The values are submitted, not controlled by React state that shadows the URL.
 * An uncontrolled form that reads its initial values from props is what makes the
 * back button work: the browser restores the field contents, and the next submit
 * sends what the URL says.
 */
export function ExpertFilters({
  availableNow,
  minRating,
  priceMaxMinor,
}: {
  availableNow: boolean;
  minRating: number | null;
  priceMaxMinor: number | null;
}) {
  const t = useTranslations('directory');
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // Narrowed so the reset link type-checks against the real route tree. A bare
  // `string` is rejected by typed routes, which is the check working — not a
  // reason to cast the href to `any` to silence it.
  const route = pathname as Route;

  // Held only to show which preset is active while the form is open. It is not
  // the source of truth — the URL is, and these re-sync when the back button
  // changes it.
  const [pendingRating, setPendingRating] = useState<string>(minRating === null ? '' : String(minRating));
  const [pendingRate, setPendingRate] = useState<string>(
    priceMaxMinor === null ? '' : String(priceMaxMinor),
  );

  function apply(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const form = new FormData(event.currentTarget);

    const next = new URLSearchParams();
    // Preserved rather than rebuilt from scratch, so a parameter this form does
    // not own (a future sort, a category) survives a filter change instead of
    // being silently dropped every time a customer touches a filter.
    for (const [key, value] of searchParams.entries()) {
      if (key !== 'available' && key !== 'rating' && key !== 'maxRate') next.set(key, value);
    }

    if (form.get('available') === 'on') next.set('available', '1');
    if (pendingRating.length > 0) next.set('rating', pendingRating);
    if (pendingRate.length > 0) next.set('maxRate', pendingRate);

    const query = next.toString();
    // `pathname` is already the locale-prefixed path this form lives on, so the
    // navigation stays inside the same locale by construction.
    router.push(query.length > 0 ? `${route}?${query}` : route, { scroll: false });
  }

  return (
    <form className="filters" onSubmit={apply} role="search">
      <label className="filters__check">
        <input
          type="checkbox"
          name="available"
          defaultChecked={availableNow}
          // The URL is the source of truth, so a change to it must be reflected
          // back into the field — otherwise navigating back to a filtered URL
          // would show an unchecked box over a filtered result set.
          key={`available-${availableNow}`}
        />
        {t('filterAvailable')}
      </label>

      <div className="filters__field">
        <label className="filters__label" htmlFor="filter-rating">
          {t('filterMinRating')}
        </label>
        <input
          id="filter-rating"
          className="filters__control"
          type="number"
          name="rating"
          min={0}
          max={5}
          step={0.5}
          value={pendingRating}
          onChange={(event) => setPendingRating(event.target.value)}
        />
      </div>

      <div className="filters__field">
        <label className="filters__label" htmlFor="filter-rate">
          {t('filterMaxRate')}
        </label>
        <input
          id="filter-rate"
          className="filters__control"
          type="number"
          name="maxRate"
          min={0}
          step={100}
          value={pendingRate}
          onChange={(event) => setPendingRate(event.target.value)}
        />
      </div>

      <div className="filters__actions">
        <button className="btn btn--primary" type="submit">
          {t('apply')}
        </button>
        {(availableNow || minRating !== null || priceMaxMinor !== null) && (
          <Link
            className="btn btn--ghost"
            href={route}
            onClick={() => {
              setPendingRating('');
              setPendingRate('');
            }}
          >
            {t('reset')}
          </Link>
        )}
      </div>
    </form>
  );
}
