import { AI_PLATFORM_URL } from './config';

/**
 * Astrology client — item M6's option screens, the RN counterpart of
 * `apps/web/src/lib/astrology-api.ts`.
 *
 * The web app proxies these calls through Next's server routes because a
 * browser must not talk to an internal service. A native client has no such
 * boundary and no proxy to borrow, so it calls the AI platform directly; the
 * endpoints are deterministic arithmetic (no provider key, no quota, no model
 * output), which is the only reason that is acceptable.
 *
 * The parsers are exported and pure so the contract is verified without an
 * emulator or a running service — the same rule every other module in this app
 * follows. Nothing here computes a chart: the math lives in one place, on the
 * AI platform, so every chart a customer sees depends on the service rather
 * than on the app version they happen to have installed.
 */

const TIMEOUT_MS = 15_000;

export const HOROSCOPE_PERIODS = ['daily', 'weekly', 'monthly', 'yearly'] as const;
export type HoroscopePeriod = (typeof HOROSCOPE_PERIODS)[number];

/** The twelve rashi, in the order the AI platform indexes them (0..11). */
export const SIGNS = [
  { index: 0, key: 'mesha', en: 'Aries', glyph: '♈' },
  { index: 1, key: 'vrishabha', en: 'Taurus', glyph: '♉' },
  { index: 2, key: 'mithuna', en: 'Gemini', glyph: '♊' },
  { index: 3, key: 'karka', en: 'Cancer', glyph: '♋' },
  { index: 4, key: 'simha', en: 'Leo', glyph: '♌' },
  { index: 5, key: 'kanya', en: 'Virgo', glyph: '♍' },
  { index: 6, key: 'tula', en: 'Libra', glyph: '♎' },
  { index: 7, key: 'vrishchika', en: 'Scorpio', glyph: '♏' },
  { index: 8, key: 'dhanu', en: 'Sagittarius', glyph: '♐' },
  { index: 9, key: 'makara', en: 'Capricorn', glyph: '♑' },
  { index: 10, key: 'kumbha', en: 'Aquarius', glyph: '♒' },
  { index: 11, key: 'meena', en: 'Pisces', glyph: '♓' },
] as const;

export type Horoscope = {
  sign: string;
  signEn: string;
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
};

export type PlanetPosition = {
  name: string;
  rashi: string;
  rashiEn: string;
  house: number;
  degreeInSign: number;
  retrograde: boolean;
};

export type Kundli = {
  name: string;
  place: string;
  locationResolved: string;
  lagna: { rashi: string; rashiEn: string; lord: string; element: string; quality: string };
  moonSign: { rashi: string; rashiEn: string };
  sunSign: { rashi: string; rashiEn: string };
  nakshatra: { name: string; pada: number };
  planets: PlanetPosition[];
  doshas: string[];
  lucky: { number: number; color: string; day: string };
};

/** Birth details, mirroring the AI platform's `BirthDetails` model. */
export type BirthDetails = {
  name: string;
  birthDate: string;
  birthTime: string;
  place: string;
  countryCode: string;
  utcOffsetMinutes: number;
};

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const asString = (value: unknown, fallback: string): string =>
  typeof value === 'string' ? value : fallback;

const asNumber = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

const asStringArray = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];

/**
 * Reads a horoscope. `null` when the headline is missing: a reading with no
 * reading in it is not a degraded response, it is one the UI cannot show
 * honestly, and `headline` is the field every other section hangs off.
 */
export function parseHoroscope(payload: unknown): Horoscope | null {
  const record = asRecord(payload);
  const headline = typeof record['headline'] === 'string' ? record['headline'] : '';
  if (headline.length === 0) return null;

  const lucky = asRecord(record['lucky']);
  return {
    sign: asString(record['sign'], ''),
    signEn: asString(record['sign_en'], ''),
    period: asString(record['period'], 'daily'),
    date: asString(record['date'], ''),
    headline,
    career: asString(record['career'], ''),
    love: asString(record['love'], ''),
    health: asString(record['health'], ''),
    finance: asString(record['finance'], ''),
    do: asString(record['do'], ''),
    avoid: asString(record['avoid'], ''),
    lucky: {
      number: asNumber(lucky['number']),
      color: asString(lucky['color'], ''),
      window: asString(lucky['window'], ''),
    },
    disclosure: asString(record['disclosure'], ''),
    disclaimer: asString(record['disclaimer'], ''),
  };
}

/**
 * Reads a birth chart. `null` without `lagna`, which is the ascendant — the
 * anchor the rest of the chart is read from.
 */
export function parseKundli(payload: unknown): Kundli | null {
  const record = asRecord(payload);
  const lagnaRaw = record['lagna'];
  if (typeof lagnaRaw !== 'object' || lagnaRaw === null) return null;
  const lagna = asRecord(lagnaRaw);
  if (typeof lagna['rashi'] !== 'string') return null;

  const moon = asRecord(record['moon_sign']);
  const sun = asRecord(record['sun_sign']);
  const nakshatra = asRecord(record['nakshatra']);
  const lucky = asRecord(record['lucky']);

  const planets: PlanetPosition[] = Array.isArray(record['planets'])
    ? record['planets'].map((entry) => {
        const planet = asRecord(entry);
        return {
          name: asString(planet['name'], ''),
          rashi: asString(planet['rashi'], ''),
          rashiEn: asString(planet['rashi_en'], ''),
          house: asNumber(planet['house']),
          degreeInSign: asNumber(planet['degree_in_sign']),
          retrograde: planet['retrograde'] === true,
        };
      })
    : [];

  return {
    name: asString(record['name'], ''),
    place: asString(record['place'], ''),
    locationResolved: asString(record['location_resolved'], ''),
    lagna: {
      rashi: asString(lagna['rashi'], ''),
      rashiEn: asString(lagna['rashi_en'], ''),
      lord: asString(lagna['lord'], ''),
      element: asString(lagna['element'], ''),
      quality: asString(lagna['quality'], ''),
    },
    moonSign: { rashi: asString(moon['rashi'], ''), rashiEn: asString(moon['rashi_en'], '') },
    sunSign: { rashi: asString(sun['rashi'], ''), rashiEn: asString(sun['rashi_en'], '') },
    nakshatra: { name: asString(nakshatra['name'], ''), pada: asNumber(nakshatra['pada']) },
    planets,
    doshas: asStringArray(record['doshas']),
    lucky: {
      number: asNumber(lucky['number']),
      color: asString(lucky['color'], ''),
      day: asString(lucky['day'], ''),
    },
  };
}

/** The error message the AI platform returned, or `null` when it returned none. */
export function errorMessage(payload: unknown): string | null {
  const detail = asRecord(asRecord(payload)['detail']);
  const message = detail['message'] ?? asRecord(payload)['message'];
  return typeof message === 'string' && message.length > 0 ? message : null;
}

/**
 * A reading for one rashi and period. Never throws: an unreachable astrology
 * service is a degradation the screen states in words, not a crash.
 */
export async function fetchHoroscope(
  sign: number,
  period: HoroscopePeriod,
): Promise<{ reading: Horoscope | null; error: string | null }> {
  try {
    const query = `sign=${encodeURIComponent(sign)}&period=${encodeURIComponent(period)}`;
    const response = await fetch(`${AI_PLATFORM_URL}/internal/v1/astrology/horoscope?${query}`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) return { reading: null, error: errorMessage(payload) };
    return { reading: parseHoroscope(payload), error: null };
  } catch {
    return { reading: null, error: null };
  }
}

/** A computed birth chart. Same never-throws rule as the horoscope. */
export async function fetchKundli(birth: BirthDetails): Promise<Kundli | null> {
  try {
    const response = await fetch(`${AI_PLATFORM_URL}/internal/v1/astrology/kundli`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        name: birth.name,
        birth_date: birth.birthDate,
        birth_time: birth.birthTime,
        place: birth.place,
        country_code: birth.countryCode,
        utc_offset_minutes: birth.utcOffsetMinutes,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return null;
    return parseKundli(await response.json().catch(() => null));
  } catch {
    return null;
  }
}
