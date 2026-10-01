'use client';

import type { Route } from 'next';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';

import { skillLabel } from '@/lib/experts';
import { asLocale } from '@/i18n/routing';
import { formatMoney, marketFor } from '@/lib/market';
import { ShieldCheckIcon, StarIcon } from './icons';
import { entryFromRanked, ShortlistToggle } from './shortlist-toggle';

/**
 * A ranked expert, from the intake response.
 *
 * Separate from `ExpertCard` on purpose. That card is a profile: it answers "who
 * is this person". This one is an *answer to a request*: it carries the score,
 * the components that produced it, and the reasons, which is what the Stage 3
 * exit gate asks for — a ranked, **explained** list. Merging the two would mean
 * one component with a mode flag and a pile of optional props, and the reasons
 * are the part that matters.
 *
 * A client component because it renders inside the ask result, which is a client
 * island. Everything it displays is data the server already decided; nothing
 * here chooses an expert or re-scores one.
 */

export type MatchComponent = {
  name: string;
  value: number;
  weight: number;
  contribution: number;
};

export type RankedExpert = {
  expert_id: string;
  name: string;
  headline: string;
  score: number;
  components: MatchComponent[];
  reasons: string[];
  warnings: string[];
  available_now: boolean;
  price_per_minute_minor: number | null;
  currency: string | null;
  city: string | null;
  rating_avg: number;
  rating_count: number;
  matched_skills: string[];
  missing_skills: string[];
};

/** Component names are API keys; these are how they read to a person. */
const COMPONENT_LABELS: Record<string, string> = {
  skill_fit: 'Skill fit',
  trust: 'Trust',
  availability: 'Availability',
  language: 'Language',
  price: 'Price',
};

export function RankedExpertCard({ expert }: { expert: RankedExpert }) {
  const t = useTranslations('expert');
  const tMatch = useTranslations('match');
  const locale = asLocale(useLocale());

  // The market comes from the currency the backend priced in, not from a
  // constant here. If the backend ever prices in a market this app does not
  // know, the fallback is India rather than a crash.
  const market = marketFor(expert.currency === 'SGD' ? 'SG' : 'IN');
  const price =
    expert.price_per_minute_minor === null
      ? null
      : formatMoney(expert.price_per_minute_minor, market);

  return (
    <article className="expert-card expert-card--ranked">
      <div className="expert-card__top">
        <div className={`avatar avatar--rank`} aria-hidden="true">
          {expert.name
            .split(/\s+/)
            .filter(Boolean)
            .slice(0, 2)
            .map((part) => part[0])
            .join('')
            .toUpperCase() || '?'}
          <span className={`avatar__dot${expert.available_now ? ' avatar__dot--on' : ''}`} />
        </div>

        <div>
          <h3 className="expert-card__name">
            {expert.name}
            <span className="score-badge" title={tMatch('scoreTitle')}>
              {expert.score.toFixed(1)}
            </span>
          </h3>
          <p className="expert-card__headline">{expert.headline}</p>
          <p className="expert-card__row" style={{ marginTop: 'var(--space-1)' }}>
            {expert.available_now ? (
              <span className="pill">
                <span className="status-dot" aria-hidden="true" />
                {t('availableNow')}
              </span>
            ) : (
              <span className="pill">
                <span className="status-dot status-dot--off" aria-hidden="true" />
                {t('bookAhead')}
              </span>
            )}
            {expert.city !== null && expert.city.length > 0 && (
              <span className="pill">{expert.city}</span>
            )}
          </p>
        </div>
      </div>

      {expert.matched_skills.length > 0 && (
        <div className="expert-card__row">
          {expert.matched_skills.slice(0, 4).map((skill) => (
            <span className="chip chip--brand" key={skill}>
              {skillLabel(skill)}
            </span>
          ))}
        </div>
      )}

      {/* The explanation. This is the whole difference between a ranked list and
          a sorted list: the customer can see which of their requirements was
          met and which was not, instead of trusting a number. */}
      {expert.reasons.length > 0 && (
        <div className="match-reasons">
          <div className="match-reasons__label">{t('matchReasons')}</div>
          <ul>
            {expert.reasons.map((reason) => (
              <li key={reason}>
                <ShieldCheckIcon size={12} /> {reason}
              </li>
            ))}
          </ul>
        </div>
      )}

      {expert.warnings.length > 0 && (
        <ul className="match-warnings">
          {expert.warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      )}

      {expert.components.length > 0 && (
        <details className="match-components">
          <summary>{tMatch('breakdown')}</summary>
          <dl>
            {expert.components.map((component) => (
              <div key={component.name}>
                <dt>{COMPONENT_LABELS[component.name] ?? component.name}</dt>
                <dd>
                  {Math.round(component.value * 100)}% × {component.weight}
                </dd>
              </div>
            ))}
          </dl>
        </details>
      )}

      <div className="expert-card__row" style={{ justifyContent: 'space-between' }}>
        {price !== null ? (
          <span className="expert-card__price">
            <strong>{price}</strong>
            {t('perMinute')}
          </span>
        ) : (
          <span className="expert-card__price">{tMatch('rateOnRequest')}</span>
        )}
        {expert.rating_count > 0 && (
          <span className="pill">
            <StarIcon size={13} /> {expert.rating_avg.toFixed(1)} ({expert.rating_count})
          </span>
        )}
      </div>

      {/* Two things at once: where to read more, and a way to keep this one. The
          card is the first place a customer sees a ranked answer, so it is where
          the decision to compare actually happens — putting the toggle only on the
          profile page would mean the customer has to visit three profiles to
          build a list of three. */}
      <div className="expert-card__footer">
        <Link
          className="btn btn--ghost"
          href={`/${locale}/experts/${encodeURIComponent(expert.expert_id)}` as Route}
        >
          {tMatch('viewProfile')}
        </Link>
        <ShortlistToggle entry={entryFromRanked(expert)} />
      </div>
    </article>
  );
}
