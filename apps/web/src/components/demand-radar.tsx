'use client';

import { useTranslations } from 'next-intl';

import { aggregateDemand, isStrongSignal, radarSize, type DemandRecord, type DemandSignal } from '@/lib/demand';
import { skillLabel } from '@/lib/experts';
import { useDemand } from './use-demand';

/**
 * The radar, and what the customer is told about their own captured request.
 *
 * This is a view of *this device's* unanswered requests, not a platform-wide
 * dashboard. It shows the requests the customer typed, aggregated. It is
 * deliberately not presented as "demand across all of India", because that would be
 * a claim about data this app does not have, and the entire value of the feature is
 * that the signal is real.
 *
 * ## What it is not
 *
 * It is not a waitlist. There is no server queue, no email, no push. A customer who
 * asks for a night-shift plumber and gets nothing is told plainly that the request
 * is saved on this device and that nobody has been notified. The moment this page
 * implies an expert will be told, it becomes a promise the platform cannot keep —
 * and a marketplace that breaks small promises loses the repeat rate the whole
 * delivery plan is built around.
 */
export function DemandRadar() {
  const t = useTranslations('demand');
  const { queue, ready, persisted, clear } = useDemand();

  // Not rendered until storage has been read, because an empty state that flashes
  // before a stored request appears is worse than a beat of nothing.
  if (!ready) return null;

  if (queue.length === 0) return <EmptyRadar />;

  const signals = aggregateDemand(queue);
  const people = radarSize(queue);
  const strongest = signals.find((signal) => isStrongSignal(signal)) ?? null;
  const top = signals[0]?.count ?? 1;

  return (
    <div className="stack">
      <div className="section__head">
        <div>
          <h2 className="section__title" style={{ fontSize: 'var(--text-lg)' }}>
            {t('title')}
          </h2>
          <p className="muted">{t('subtitle')}</p>
        </div>
        <span className="muted" style={{ fontSize: 'var(--text-xs)' }}>
          {t('customers', { count: people })}
        </span>
      </div>

      {/* The one bar worth recruiting for, called out on its own. "Eight bars" is a
          chart; "three people want this skill in Hyderabad" is a decision, and only
          the second is actionable. */}
      {strongest !== null && (
        <p className="human-badge">
          {t('strong')}: {labelFor(strongest)} ({strongest.count})
        </p>
      )}

      {signals.length === 0 ? (
        // Captured, but the classifier placed none of them anywhere. Still worth
        // showing, because an unplaceable request is the edge of what the platform
        // can do — which is the most interesting thing on a radar.
        <p className="muted">{t('unclassified')}</p>
      ) : (
        <ul className="radar" style={{ listStyle: 'none', padding: 0, marginTop: 'var(--space-4)' }}>
          {signals.map((signal) => (
            <li className="radar__row" key={`${signal.dimension}:${signal.key}`}>
              <span className="radar__key">
                {labelFor(signal)}
                {isStrongSignal(signal) ? null : <span className="muted"> · {t('weak')}</span>}
              </span>

              {/* Width is a proportion of the busiest bar on this device, which is
                  the only comparison the data actually supports. It is decorative
                  either way, so it is hidden from a screen reader and the count is
                  stated next to it. */}
              <span className="radar__track" aria-hidden="true">
                <span
                  className={`radar__fill${isStrongSignal(signal) ? '' : ' radar__fill--weak'}`}
                  style={{ width: `${Math.round((signal.count / top) * 100)}%` }}
                />
              </span>

              <span className="radar__count">
                {t('customers', { count: signal.count })}
                {signal.peakUrgency !== null ? ` · ${signal.peakUrgency}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}

      {/* The requests verbatim, because the classification is the platform's opinion
          and the words are the customer's. Anyone acting on this signal needs the
          sentence, not just the bar. */}
      <details className="radar__summary" style={{ marginTop: 'var(--space-5)' }}>
        <summary>{t('showRequests', { count: queue.length })}</summary>
        <ul>
          {queue.map((record) => (
            <li key={record.id}>
              <p>{record.text}</p>
              <p className="muted" style={{ fontSize: 'var(--text-xs)' }}>
                {describeRecord(record)}
              </p>
            </li>
          ))}
        </ul>
      </details>

      <p className={`storage-note${persisted === false ? ' storage-note--warn' : ''}`}>
        {persisted === false ? t('notPersisted') : t('captured')}
      </p>

      <button className="btn btn--ghost" type="button" onClick={clear}>
        {t('clear')}
      </button>
    </div>
  );
}

function EmptyRadar() {
  const t = useTranslations('demand');

  return (
    <div className="empty-state">
      <h2 className="section__title" style={{ fontSize: 'var(--text-lg)' }}>
        {t('title')}
      </h2>
      <p>{t('empty')}</p>
      {/* Says why the list is empty, which is more use than the emptiness itself. */}
      <p className="muted" style={{ marginTop: 'var(--space-3)' }}>
        {t('emptyWhy')}
      </p>
    </div>
  );
}

/**
 * A skill key reads as a skill; a category key stays a category key.
 *
 * The dimension matters because the two carry different weight — "electrical" is
 * something to recruit for, "Home Services" is a filing cabinet — and printing both
 * as a bare key would throw that away.
 */
function labelFor(signal: DemandSignal): string {
  return signal.dimension === 'skill' ? skillLabel(signal.key) : signal.key;
}

function describeRecord(record: DemandRecord): string {
  return [
    record.city,
    record.categoryKey,
    record.skills.map((skill) => skillLabel(skill)).join(', '),
    record.urgency,
    record.channel,
  ]
    .filter((part): part is string => part !== null && part.length > 0)
    .join(' · ');
}
