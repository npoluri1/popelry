import { describe, expect, it } from 'vitest';

import { errorMessage, parseHoroscope, parseKundli } from './astrology';

const reading = {
  sign: 'Mesha',
  sign_en: 'Aries',
  sign_index: 0,
  element: 'fire',
  quality: 'cardinal',
  period: 'daily',
  date: '2026-10-05',
  headline: 'Start the thing you have been circling.',
  career: 'Ship the draft.',
  love: 'Say the plain thing.',
  health: 'Walk before you think.',
  finance: 'No new subscriptions.',
  do: 'Ask for the deadline.',
  avoid: 'Starting two things at once.',
  lucky: { number: 9, color: 'Crimson', window: '10:00–11:00' },
  disclosure: 'ai_assistant',
  disclaimer: 'For entertainment only.',
};

const chart = {
  name: 'Asha',
  birth_local: '1994-04-12 06:30',
  place: 'Pune',
  location_resolved: 'Pune, IN (exact)',
  lagna: {
    rashi: 'Mesha',
    rashi_en: 'Aries',
    rashi_index: 0,
    degree_in_sign: 12.4,
    lord: 'Mangala',
    element: 'fire',
    quality: 'cardinal',
  },
  moon_sign: { rashi: 'Vrishabha', rashi_en: 'Taurus', rashi_index: 1, degree_in_sign: 4.2 },
  sun_sign: { rashi: 'Meena', rashi_en: 'Pisces', rashi_index: 11 },
  nakshatra: { name: 'Bharani', index: 2, pada: 3 },
  planets: [
    {
      name: 'Mangala',
      rashi: 'Mesha',
      rashi_en: 'Aries',
      rashi_index: 0,
      degree_in_sign: 12.4,
      house: 1,
      retrograde: false,
    },
  ],
  doshas: ['Mangal dosha'],
  lucky: { number: 9, color: 'Crimson', day: 'Tuesday' },
};

describe('parseHoroscope', () => {
  it('reads a full reading', () => {
    const parsed = parseHoroscope(reading);
    expect(parsed?.sign).toBe('Mesha');
    expect(parsed?.headline).toContain('circling');
    expect(parsed?.lucky.number).toBe(9);
    expect(parsed?.lucky.window).toBe('10:00–11:00');
    expect(parsed?.disclaimer).toBe('For entertainment only.');
  });

  it('returns null without a headline rather than rendering empty sections', () => {
    expect(parseHoroscope({ sign: 'Mesha', career: 'Ship the draft.' })).toBeNull();
    expect(parseHoroscope(null)).toBeNull();
    expect(parseHoroscope('daily')).toBeNull();
  });

  it('defaults the period instead of showing a blank tab', () => {
    expect(parseHoroscope({ headline: 'x' })?.period).toBe('daily');
  });
});

describe('parseKundli', () => {
  it('reads the chart, planets and doshas', () => {
    const parsed = parseKundli(chart);
    expect(parsed?.lagna.rashi).toBe('Mesha');
    expect(parsed?.lagna.lord).toBe('Mangala');
    expect(parsed?.moonSign.rashiEn).toBe('Taurus');
    expect(parsed?.nakshatra).toEqual({ name: 'Bharani', pada: 3 });
    expect(parsed?.planets).toHaveLength(1);
    expect(parsed?.planets[0]?.retrograde).toBe(false);
    expect(parsed?.doshas).toEqual(['Mangal dosha']);
    expect(parsed?.lucky.day).toBe('Tuesday');
    expect(parsed?.locationResolved).toBe('Pune, IN (exact)');
  });

  it('returns null without an ascendant — the chart cannot be read without it', () => {
    expect(parseKundli({ moon_sign: { rashi: 'Taurus' } })).toBeNull();
    expect(parseKundli({ lagna: {} })).toBeNull();
    expect(parseKundli(undefined)).toBeNull();
  });

  it('treats a missing planet list as empty rather than failing the screen', () => {
    const parsed = parseKundli({ ...chart, planets: 'not a list' });
    expect(parsed?.planets).toEqual([]);
    expect(parsed?.doshas).toEqual(['Mangal dosha']);
  });
});

describe('errorMessage', () => {
  it('reads the FastAPI detail envelope', () => {
    expect(errorMessage({ detail: { code: 'VALIDATION_ERROR', message: 'sign must be 0..11' } })).toBe(
      'sign must be 0..11',
    );
  });

  it('returns null when there is no message to show', () => {
    expect(errorMessage(null)).toBeNull();
    expect(errorMessage({ detail: { code: 'VALIDATION_ERROR' } })).toBeNull();
  });
});
