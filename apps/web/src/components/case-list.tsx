'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';

import { asLocale } from '@/i18n/routing';
import { latestExperts, turnCount, type Thread } from '@/lib/threads';
import { useThreads } from './use-threads';

/**
 * The case list.
 *
 * A thread is a *case*, the word the delivery plan has used from the start, and
 * the list is what turns the product from a search box into a platform: a customer
 * who comes back says "still not fixed" and the platform knows what "still" means.
 *
 * ## Resume is a button, not a link
 *
 * Continuing a case re-sends the accumulated context through `POST /v1/intake` —
 * the same endpoint, the same safety pipeline, the same server-side ranking. It is
 * a request, so it belongs to the ask island rather than to navigational plumbing:
 * this component reports which thread was picked and the parent does the sending,
 * keeping one code path for intake instead of letting a second one live in a list.
 */
export function CaseList({ onResume }: { onResume: (thread: Thread) => void }) {
  const t = useTranslations('cases');
  const locale = asLocale(useLocale());
  const { threads, ready, persisted, clear, remove } = useThreads();

  if (!ready) return null;

  if (threads.length === 0) {
    return (
      <div className="empty-state">
        <p>{t('empty')}</p>
      </div>
    );
  }

  return (
    <div className="stack">
      <div className="section__head">
        <span className="muted" style={{ fontSize: 'var(--text-xs)' }}>
          {t('limit', { count: threads.length })}
        </span>
        <button className="btn btn--ghost" type="button" onClick={clear}>
          {t('clear')}
        </button>
      </div>

      <ul className="case-list">
        {threads.map((thread) => {
          const experts = latestExperts(thread);
          return (
            <li className={`case${thread.status === 'matched' ? ' case--matched' : ''}`} key={thread.id}>
              <div className="case__head">
                <div>
                  <p className="case__title">{thread.title}</p>
                  <p className="case__meta">
                    <span>{thread.status === 'matched' ? t('matched') : t('open')}</span>
                    <span aria-hidden="true">·</span>
                    <span>{t('turns', { count: turnCount(thread) })}</span>
                    {thread.categoryKey !== null && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{thread.categoryKey}</span>
                      </>
                    )}
                  </p>
                </div>

                {/* The case's own words, not a summary. The title is truncated to
                    sixty characters; the excerpt is the whole first request, which
                    is the fastest way to tell two similar cases apart. */}
                <p className="case__excerpt">{thread.originalText}</p>
              </div>

              {experts.length > 0 && (
                <p className="case__meta" style={{ marginTop: 'var(--space-2)' }}>
                  <span>{t('lastExperts')}: </span>
                  {experts.map((id) => (
                    <Link
                      className="chip"
                      key={id}
                      href={`/${locale}/experts/${encodeURIComponent(id)}` as Route}
                    >
                      {id}
                    </Link>
                  ))}
                </p>
              )}

              <div className="case__actions">
                <button className="btn btn--primary" type="button" onClick={() => onResume(thread)}>
                  {t('resume')}
                </button>
                <button
                  className="btn btn--ghost"
                  type="button"
                  onClick={() => remove(thread.id)}
                  aria-label={t('removeOne')}
                >
                  {t('removeOne')}
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      <p className={`storage-note${persisted === false ? ' storage-note--warn' : ''}`}>
        {persisted === false ? t('notPersisted') : t('localOnly')}
      </p>
    </div>
  );
}