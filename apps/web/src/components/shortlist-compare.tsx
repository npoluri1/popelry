'use client';

import type { Route } from 'next';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';

import { asLocale } from '@/i18n/routing';
import type { ShortlistEntry } from '@/lib/shortlist';
import { StarIcon } from './icons';
import { useShortlistState } from './shortlist-context';
import { formatRate } from './shortlist-toggle';

/**
 * The compare table.
 *
 * This is the whole point of the shortlist, and the reason it is a table rather
 * than three cards stacked vertically: choosing between plausible experts is an
 * act of comparison, and a vertical stack makes the customer hold three
 * attributes in their head to do it. Putting rate, rating and reasons on the same
 * row for the same person is what turns three options into a decision.
 *
 * ## The rows are the ones a customer actually weighs
 *
 * Price, rating, availability, and why they were matched. Deliberately *not* a
 * top-line composite trust score: a composite is useful for ranking and useless
 * for choosing, because it hides the thing the customer is anxious about. This
 * person is cheap and well reviewed, that one is expensive and excellent, and a
 * single number cannot say which trade is being offered.
 *
 * ## The columns scroll, they do not reflow
 *
 * Three experts is three columns, which is wider than a phone. Reflowing to a
 * stack would put one expert's rate on a different line from their rating, and
 * comparison is the entire activity here — so it scrolls horizontally.
 */
export function ShortlistCompare() {
  const t = useTranslations('shortlist');
  // Routes are locale-scoped, so the href has to be built from the live locale
  // rather than hard-coded to `/experts/…`. Next's typed routes reject a template
  // literal that is not rooted at a known segment, which is the check that
  // catches a link to a page that was renamed.
  const locale = asLocale(useLocale());
  const { entries, ready, persisted, clear, remove } = useShortlistState();

  if (!ready) return null;

  if (entries.length === 0) {
    return (
      <div className="empty-state">
        <p>{t('empty')}</p>
        <p style={{ marginTop: 'var(--space-4)' }}>
          <Link className="btn btn--primary" href={`/${locale}/experts`}>
            {t('emptyCta')}
          </Link>
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="section__head" style={{ marginBottom: 'var(--space-4)' }}>
        <span className="muted" style={{ fontSize: 'var(--text-xs)' }}>
          {t('limit', { count: entries.length })}
        </span>
        <button className="btn btn--ghost" type="button" onClick={clear}>
          {t('clear')}
        </button>
      </div>

      <div className="compare-scroll">
        <table className="compare">
          <caption className="visually-hidden">{t('title')}</caption>
          <thead>
            <tr>
              <th scope="col" className="compare__axis">
                <span className="visually-hidden">{t('axis')}</span>
              </th>
              {entries.map((entry) => (
                <th scope="col" key={entry.id}>
                  <div className="compare__expert">
                    <span>{entry.name}</span>
                    <span className="pill">
                      <span
                        className={`status-dot${entry.availableNow ? '' : ' status-dot--off'}`}
                        aria-hidden="true"
                      />
                      {entry.availableNow ? t('availableNow') : t('bookAhead')}
                    </span>
                  </div>
                  <p className="muted compare__headline">{entry.headline}</p>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <CompareRow label={t('rate')} entries={entries}>
              {(entry) => {
                if (entry.pricePerMinuteMinor === null) {
                  return <span className="muted">{t('unknown')}</span>;
                }
                return (
                  <span className="compare__price">
                    {formatRate(entry, t)}
                    {entry.id === cheapestOf(entries).id && (
                      <span className="chip chip--brand">{t('cheapest')}</span>
                    )}
                  </span>
                );
              }}
            </CompareRow>

            <CompareRow label={t('rating')} entries={entries}>
              {(entry) =>
                entry.rating === null ? (
                  <span className="muted">{t('unknown')}</span>
                ) : (
                  <span className="pill">
                    <StarIcon size={13} /> {entry.rating.toFixed(1)}
                    {entry.rating === bestRatingOf(entries) && (
                      <span className="chip chip--brand">{t('bestRated')}</span>
                    )}
                  </span>
                )
              }
            </CompareRow>

            <CompareRow label={t('why')} entries={entries}>
              {(entry) =>
                entry.reasons.length === 0 ? (
                  <span className="muted">{t('notRanked')}</span>
                ) : (
                  <ul className="compare__skills">
                    {entry.reasons.slice(0, 3).map((reason) => (
                      <li key={reason} className="chip">
                        {reason}
                      </li>
                    ))}
                  </ul>
                )
              }
            </CompareRow>

            <CompareRow label={t('actions')} entries={entries}>
              {(entry) => (
                <div className="compare__actions">
                  <Link
                    className="btn btn--primary"
                    href={
                      `/${locale}/experts/${encodeURIComponent(entry.id)}` as Route
                    }
                  >
                    {t('viewProfile')}
                  </Link>
                  <button className="btn btn--ghost" type="button" onClick={() => remove(entry.id)}>
                    {t('remove')}
                  </button>
                </div>
              )}
            </CompareRow>
          </tbody>
        </table>
      </div>

      <p className={`storage-note${persisted === false ? ' storage-note--warn' : ''}`}>
        {persisted === false ? t('notPersisted') : t('savedHere')}
      </p>
    </>
  );
}

/**
 * One row per axis, one cell per expert.
 *
 * The renderer is a callback so each row can choose its own cell markup — a rate
 * and a rating do not want the same element — while the table structure, the
 * scope attributes and the keying stay in one place.
 */
function CompareRow({
  label,
  entries,
  children,
}: {
  label: string;
  entries: readonly ShortlistEntry[];
  children: (entry: ShortlistEntry) => React.ReactNode;
}) {
  return (
    <tr>
      <th scope="row" className="compare__axis">
        {label}
      </th>
      {entries.map((entry) => (
        <td key={entry.id}>{children(entry)}</td>
      ))}
    </tr>
  );
}

/**
 * The cheapest entry that actually quoted a price, or the first if none did.
 *
 * Unpriced entries are excluded before the reduce rather than compared inside it,
 * so the accumulator's `pricePerMinuteMinor` is known non-null — a null treated as
 * zero would make an expert with no published rate look like the cheapest thing
 * on the page, which is the one comparison in this table that must never be wrong.
 */
function cheapestOf(entries: readonly ShortlistEntry[]): ShortlistEntry {
  const first = entries[0];
  if (first === undefined) throw new Error('cheapestOf called with an empty shortlist');

  const priced = entries.filter(
    (entry): entry is ShortlistEntry & { pricePerMinuteMinor: number } =>
      entry.pricePerMinuteMinor !== null,
  );
  if (priced.length === 0) return first;

  return priced.reduce((best, entry) => (entry.pricePerMinuteMinor < best.pricePerMinuteMinor ? entry : best));
}

/** The highest reported rating. Zero when nobody has one, so no badge shows. */
function bestRatingOf(entries: readonly ShortlistEntry[]): number {
  return Math.max(...entries.map((entry) => entry.rating ?? 0));
}
