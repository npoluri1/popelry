'use client';

import { useTranslations } from 'next-intl';
import { useState, useSyncExternalStore } from 'react';

import {
  getServerSnapshot,
  getSnapshot,
  storeAdd,
  subscribe,
} from '@/lib/report-history-store';

interface Section {
  heading: string;
  body: string;
}

interface Report {
  kind: string;
  title: string;
  sections: Section[];
  doshas: string[];
  disclosure: string;
  disclaimer: string;
}

type HistoryEntry = {
  kind: string;
  title: string;
  at: string;
};

const KINDS = ['career', 'love', 'marriage', 'general'] as const;

/**
 * Paid-style AI reports: pick a kind, enter birth details, get a structured
 * reading.
 *
 * History lives in localStorage behind `lib/report-history-store.ts` — reports
 * here are generated, not purchased, and putting a browsing trail on a server
 * would be state nobody asked for.
 */
export function ReportPanel() {
  const t = useTranslations('reports');
  const [kind, setKind] = useState<(typeof KINDS)[number]>('general');
  const [name, setName] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [birthTime, setBirthTime] = useState('12:00');
  const [place, setPlace] = useState('');
  const [country, setCountry] = useState('IN');
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const { entries: history } = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const generate = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/astrology/report', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          kind,
          person: {
            name,
            birth_date: birthDate,
            birth_time: birthTime,
            place,
            country_code: country,
            utc_offset_minutes: country === 'SG' ? 480 : 330,
          },
        }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        const message = (payload as { error?: { message?: string } } | null)?.error?.message;
        setError(message || t('unavailable'));
        setReport(null);
        return;
      }
      const generated = payload as Report;
      setReport(generated);
      const entry: HistoryEntry = {
        kind: generated.kind,
        title: generated.title,
        at: new Date().toISOString().slice(0, 10),
      };
      storeAdd(entry);
    } catch {
      setError(t('unavailable'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card astro-card">
      <form onSubmit={generate} className="auth-form">
        <p className="field">
          <label htmlFor="report-kind">{t('kind')}</label>
          <select
            id="report-kind"
            value={kind}
            onChange={(event) => setKind(event.target.value as (typeof KINDS)[number])}
          >
            {KINDS.map((entry) => (
              <option key={entry} value={entry}>
                {t(`kinds.${entry}`)}
              </option>
            ))}
          </select>
        </p>
        <p className="field">
          <label htmlFor="report-name">{t('name')}</label>
          <input id="report-name" value={name} onChange={(event) => setName(event.target.value)} />
        </p>
        <div className="birth-grid">
          <p className="field">
            <label htmlFor="report-date">{t('dob')}</label>
            <input
              id="report-date"
              type="date"
              required
              value={birthDate}
              onChange={(event) => setBirthDate(event.target.value)}
            />
          </p>
          <p className="field">
            <label htmlFor="report-time">{t('tob')}</label>
            <input
              id="report-time"
              type="time"
              required
              value={birthTime}
              onChange={(event) => setBirthTime(event.target.value)}
            />
          </p>
          <p className="field">
            <label htmlFor="report-place">{t('place')}</label>
            <input
              id="report-place"
              required
              value={place}
              onChange={(event) => setPlace(event.target.value)}
              placeholder={t('placePlaceholder')}
            />
          </p>
          <p className="field">
            <label htmlFor="report-country">{t('country')}</label>
            <select
              id="report-country"
              value={country}
              onChange={(event) => setCountry(event.target.value)}
            >
              <option value="IN">India</option>
              <option value="SG">Singapore</option>
            </select>
          </p>
        </div>

        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}

        <button className="btn btn--warm" type="submit" disabled={busy}>
          {busy ? t('working') : t('generate')}
        </button>
      </form>

      {report ? (
        <article className="astro-reading">
          <h3 className="form-subhead">{report.title}</h3>
          {report.sections.map((section) => (
            <section key={section.heading}>
              <h4 className="astro-reading__section">{section.heading}</h4>
              <p>{section.body}</p>
            </section>
          ))}
          <p className="astro-reading__disclaimer">{report.disclaimer}</p>
        </article>
      ) : null}

      {history.length > 0 ? (
        <section className="wallet__label">
          <h3 className="form-subhead">{t('history')}</h3>
          <ul className="session-list">
            {history.map((entry, index) => (
              <li key={`${entry.title}-${entry.at}-${index}`} className="session-list__item">
                {entry.title} — {entry.at}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
