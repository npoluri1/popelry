'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

interface Planet {
  name: string;
  rashi: string;
  rashi_en: string;
  house: number;
  degree_in_sign: number;
  retrograde: boolean;
}

interface Kundli {
  name: string;
  place: string;
  location_resolved: string;
  lagna: { rashi: string; rashi_en: string; lord: string; element: string; quality: string; degree_in_sign: number };
  moon_sign: { rashi: string; rashi_en: string; degree_in_sign: number };
  sun_sign: { rashi: string; rashi_en: string };
  nakshatra: { name: string; pada: number };
  planets: Planet[];
  doshas: string[];
  lucky: { number: number; color: string; day: string };
}

interface Koota {
  key: string;
  name: string;
  max: number;
  points: number;
  note: string;
}

interface MatchResult {
  score: number;
  max_score: number;
  percent: number;
  band: string;
  kootas: Koota[];
  doshas: string[];
  boy_nakshatra: string;
  girl_nakshatra: string;
}

interface BirthField {
  name: string;
  birth_date: string;
  birth_time: string;
  place: string;
}

const EMPTY_BIRTH: BirthField = { name: '', birth_date: '', birth_time: '12:00', place: '' };

const asBirth = (value: BirthField, countryCode: string) => ({
  name: value.name,
  birth_date: value.birth_date,
  birth_time: value.birth_time,
  place: value.place,
  country_code: countryCode,
  utc_offset_minutes: countryCode === 'SG' ? 480 : 330,
});

type Tab = 'kundli' | 'match';

/**
 * Kundli + matching — two tabs over one page.
 *
 * Both posts go through this app's proxy to the AI platform, where the math
 * lives (real ephemeris, sidereal zodiac, whole-sign houses). The client never
 * computes a chart: a browser-side astrology engine would be a second
 * implementation to keep honest, and every chart in the product would then
 * depend on the app version a customer happens to have installed.
 */
export function KundliPanel() {
  const t = useTranslations('kundli');
  const [tab, setTab] = useState<Tab>('kundli');
  const [country, setCountry] = useState('IN');
  const [birth, setBirth] = useState<BirthField>(EMPTY_BIRTH);
  const [boy, setBoy] = useState<BirthField>(EMPTY_BIRTH);
  const [girl, setGirl] = useState<BirthField>(EMPTY_BIRTH);
  const [chart, setChart] = useState<Kundli | null>(null);
  const [match, setMatch] = useState<MatchResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const post = async <T,>(path: string, body: unknown): Promise<T | null> => {
    try {
      const response = await fetch(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        const message = (payload as { error?: { message?: string } } | null)?.error?.message;
        setError(message || t('unavailable'));
        return null;
      }
      return payload as T;
    } catch {
      setError(t('unavailable'));
      return null;
    }
  };

  const submitKundli = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await post<Kundli>('/api/astrology/kundli', asBirth(birth, country));
    setChart(result);
    setBusy(false);
  };

  const submitMatch = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await post<MatchResult>('/api/astrology/match', {
      boy: asBirth(boy, country),
      girl: asBirth(girl, country),
    });
    setMatch(result);
    setBusy(false);
  };

  const birthFields = (
    prefix: string,
    value: BirthField,
    onChange: (next: BirthField) => void,
    withName: boolean,
  ) => (
    <>
      {withName ? (
        <p className="field">
          <label htmlFor={`${prefix}-name`}>{t('fields.name')}</label>
          <input
            id={`${prefix}-name`}
            value={value.name}
            onChange={(event) => onChange({ ...value, name: event.target.value })}
            placeholder={t('fields.namePlaceholder')}
          />
        </p>
      ) : null}
      <p className="field">
        <label htmlFor={`${prefix}-date`}>{t('fields.dob')}</label>
        <input
          id={`${prefix}-date`}
          type="date"
          required
          value={value.birth_date}
          onChange={(event) => onChange({ ...value, birth_date: event.target.value })}
        />
      </p>
      <p className="field">
        <label htmlFor={`${prefix}-time`}>{t('fields.tob')}</label>
        <input
          id={`${prefix}-time`}
          type="time"
          required
          value={value.birth_time}
          onChange={(event) => onChange({ ...value, birth_time: event.target.value })}
        />
        <span className="field__hint">{t('fields.tobHint')}</span>
      </p>
      <p className="field">
        <label htmlFor={`${prefix}-place`}>{t('fields.place')}</label>
        <input
          id={`${prefix}-place`}
          required
          value={value.place}
          onChange={(event) => onChange({ ...value, place: event.target.value })}
          placeholder={t('fields.placePlaceholder')}
        />
      </p>
    </>
  );

  return (
    <div className="card astro-card">
      <div className="auth-tabs" role="tablist" aria-label={t('tabsLabel')}>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'kundli'}
          className={`auth-tabs__tab${tab === 'kundli' ? ' auth-tabs__tab--active' : ''}`}
          onClick={() => setTab('kundli')}
        >
          {t('tabs.chart')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'match'}
          className={`auth-tabs__tab${tab === 'match' ? ' auth-tabs__tab--active' : ''}`}
          onClick={() => setTab('match')}
        >
          {t('tabs.match')}
        </button>
      </div>

      <p className="field">
        <label htmlFor="kundli-country">{t('fields.country')}</label>
        <select id="kundli-country" value={country} onChange={(event) => setCountry(event.target.value)}>
          <option value="IN">India (IST)</option>
          <option value="SG">Singapore (SGT)</option>
        </select>
      </p>

      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}

      {tab === 'kundli' ? (
        <form onSubmit={submitKundli} className="auth-form">
          {birthFields('kundli', birth, setBirth, true)}
          <button className="btn btn--primary" type="submit" disabled={busy}>
            {busy ? t('working') : t('generate')}
          </button>
        </form>
      ) : (
        <form onSubmit={submitMatch} className="auth-form">
          <h3 className="form-subhead">{t('boy')}</h3>
          {birthFields('boy', boy, setBoy, true)}
          <h3 className="form-subhead">{t('girl')}</h3>
          {birthFields('girl', girl, setGirl, true)}
          <button className="btn btn--primary" type="submit" disabled={busy}>
            {busy ? t('working') : t('matchSubmit')}
          </button>
        </form>
      )}

      {chart ? (
        <article className="astro-chart">
          <h3 className="form-subhead">{t('result.chartTitle', { name: chart.name || t('you') })}</h3>
          <p className="astro-chart__line">
            {t('result.lagna')}: <strong>{chart.lagna.rashi}</strong> ({chart.lagna.rashi_en}) ·{' '}
            {t('result.lord')}: {chart.lagna.lord} · {chart.lagna.degree_in_sign.toFixed(2)}°
          </p>
          <p className="astro-chart__line">
            {t('result.moon')}: <strong>{chart.moon_sign.rashi}</strong> ({chart.moon_sign.rashi_en}) ·{' '}
            {t('result.sun')}: {chart.sun_sign.rashi} ({chart.sun_sign.rashi_en})
          </p>
          <p className="astro-chart__line">
            {t('result.nakshatra')}: <strong>{chart.nakshatra.name}</strong> — {t('result.pada')}{' '}
            {chart.nakshatra.pada}
          </p>
          <table className="astro-table">
            <thead>
              <tr>
                <th>{t('result.planet')}</th>
                <th>{t('result.rashi')}</th>
                <th>{t('result.house')}</th>
                <th>{t('result.degree')}</th>
              </tr>
            </thead>
            <tbody>
              {chart.planets.map((planet) => (
                <tr key={planet.name}>
                  <td>
                    {planet.name}
                    {planet.retrograde ? ' ℞' : ''}
                  </td>
                  <td>{planet.rashi}</td>
                  <td>{planet.house}</td>
                  <td>{planet.degree_in_sign.toFixed(2)}°</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="astro-chart__line">
            {t('result.doshas')}:{' '}
            {chart.doshas.length > 0 ? (
              <strong className="dosha-flag">{chart.doshas.join(', ')}</strong>
            ) : (
              t('result.noDoshas')
            )}
          </p>
          {chart.location_resolved === 'approximate' ? (
            <p className="form-notice">{t('result.approxPlace')}</p>
          ) : null}
          <p className="astro-reading__disclaimer">{t('disclaimer')}</p>
        </article>
      ) : null}

      {match ? (
        <article className="astro-match">
          <h3 className="form-subhead">{t('result.matchTitle')}</h3>
          <p className="astro-match__score">
            <strong>{match.score}</strong> / {match.max_score} ({match.percent}%)
            <span className={`astro-match__band astro-match__band--${match.band.toLowerCase()}`}>
              {t(`bands.${match.band}`)}
            </span>
          </p>
          <div className="astro-match__bar" aria-hidden="true">
            <span style={{ width: `${Math.min(100, match.percent)}%` }} />
          </div>
          <table className="astro-table">
            <thead>
              <tr>
                <th>{t('result.koota')}</th>
                <th>{t('result.points')}</th>
                <th>{t('result.note')}</th>
              </tr>
            </thead>
            <tbody>
              {match.kootas.map((koota) => (
                <tr key={koota.key}>
                  <td>{koota.name}</td>
                  <td>
                    {koota.points} / {koota.max}
                  </td>
                  <td>{koota.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="astro-chart__line">
            {t('result.stars')}: {match.boy_nakshatra} · {match.girl_nakshatra}
          </p>
          <p className="astro-chart__line">
            {t('result.doshas')}:{' '}
            {match.doshas.length > 0 ? (
              <strong className="dosha-flag">{match.doshas.join(', ')}</strong>
            ) : (
              t('result.noDoshas')
            )}
          </p>
          <p className="astro-reading__disclaimer">{t('disclaimer')}</p>
        </article>
      ) : null}
    </div>
  );
}
