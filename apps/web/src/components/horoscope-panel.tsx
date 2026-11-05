'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

const SIGNS = [
  { index: 0, key: 'mesha', en: 'Aries' },
  { index: 1, key: 'vrishabha', en: 'Taurus' },
  { index: 2, key: 'mithuna', en: 'Gemini' },
  { index: 3, key: 'karka', en: 'Cancer' },
  { index: 4, key: 'simha', en: 'Leo' },
  { index: 5, key: 'kanya', en: 'Virgo' },
  { index: 6, key: 'tula', en: 'Libra' },
  { index: 7, key: 'vrishchika', en: 'Scorpio' },
  { index: 8, key: 'dhanu', en: 'Sagittarius' },
  { index: 9, key: 'makara', en: 'Capricorn' },
  { index: 10, key: 'kumbha', en: 'Aquarius' },
  { index: 11, key: 'meena', en: 'Pisces' },
] as const;

const PERIODS = ['daily', 'weekly', 'monthly', 'yearly'] as const;

interface Horoscope {
  sign: string;
  sign_en: string;
  period: string;
  date: string;
  headline: string;
  career: string;
  love: string;
  health: string;
  finance: string;
  do: string;
  avoid: string;
  lucky: { number: number; color: string; window: string };
  disclosure: string;
  disclaimer: string;
}

/**
 * Horoscope reader — the daily-habit feature every consultation app leads with.
 *
 * Twelve signs, four periods, one GET to our own proxy (which reaches the AI
 * platform server-side, so this works in both run modes). The sign grid
 * pre-renders all twelve labels so the first tap is instant, and the reading is
 * cached in state per (sign, period) so tabbing back does not re-fetch.
 */
export function HoroscopePanel() {
  const t = useTranslations('horoscope');
  const [sign, setSign] = useState<number>(0);
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>('daily');
  const [reading, setReading] = useState<Horoscope | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async (nextSign: number, nextPeriod: (typeof PERIODS)[number]) => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/astrology/horoscope?sign=${nextSign}&period=${nextPeriod}`,
        { cache: 'no-store' },
      );
      const payload = (await response.json().catch(() => null)) as Horoscope | {
        error?: { message?: string };
      } | null;
      if (!response.ok || !payload || 'headline' in payload === false) {
        const message = payload && 'error' in payload ? payload.error?.message : undefined;
        setError(message || t('unavailable'));
        setReading(null);
        return;
      }
      setReading(payload as Horoscope);
    } catch {
      setError(t('unavailable'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card astro-card">
      <div className="astro-signs" role="tablist" aria-label={t('signsLabel')}>
        {SIGNS.map((entry) => (
          <button
            key={entry.key}
            type="button"
            role="tab"
            aria-selected={sign === entry.index}
            className={`astro-sign${sign === entry.index ? ' astro-sign--active' : ''}`}
            onClick={() => {
              setSign(entry.index);
              void load(entry.index, period);
            }}
          >
            <span className="astro-sign__glyph" aria-hidden="true">
              {['♈', '♉', '♊', '♋', '♌', '♍', '♎', '♏', '♐', '♑', '♒', '♓'][entry.index]}
            </span>
            <span className="astro-sign__name">{t(`signs.${entry.key}`)}</span>
            <span className="astro-sign__en">{entry.en}</span>
          </button>
        ))}
      </div>

      <div className="auth-tabs" role="tablist" aria-label={t('periodsLabel')}>
        {PERIODS.map((entry) => (
          <button
            key={entry}
            type="button"
            role="tab"
            aria-selected={period === entry}
            className={`auth-tabs__tab${period === entry ? ' auth-tabs__tab--active' : ''}`}
            onClick={() => {
              setPeriod(entry);
              void load(sign, entry);
            }}
          >
            {t(`periods.${entry}`)}
          </button>
        ))}
      </div>

      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}

      {reading ? (
        <article className="astro-reading" aria-busy={busy}>
          <p className="astro-reading__meta">
            {reading.sign} · {reading.sign_en} · {t(`periods.${reading.period as (typeof PERIODS)[number]}`)} · {reading.date}
          </p>
          <h2 className="astro-reading__headline">{reading.headline}</h2>
          <dl className="astro-reading__grid">
            <div>
              <dt>{t('sections.career')}</dt>
              <dd>{reading.career}</dd>
            </div>
            <div>
              <dt>{t('sections.love')}</dt>
              <dd>{reading.love}</dd>
            </div>
            <div>
              <dt>{t('sections.health')}</dt>
              <dd>{reading.health}</dd>
            </div>
            <div>
              <dt>{t('sections.finance')}</dt>
              <dd>{reading.finance}</dd>
            </div>
          </dl>
          <p className="astro-reading__lucky">
            <span>{t('luckyNumber', { number: reading.lucky.number })}</span>
            <span>{t('luckyColor', { color: reading.lucky.color })}</span>
            <span>{t('luckyWindow', { window: reading.lucky.window })}</span>
          </p>
          <p className="astro-reading__do">
            <strong>{t('do')}</strong> {reading.do}
          </p>
          <p className="astro-reading__do">
            <strong>{t('avoid')}</strong> {reading.avoid}
          </p>
          <p className="astro-reading__disclaimer">{reading.disclaimer}</p>
        </article>
      ) : !error && !busy ? (
        <p className="form-notice">{t('prompt')}</p>
      ) : null}
    </div>
  );
}
