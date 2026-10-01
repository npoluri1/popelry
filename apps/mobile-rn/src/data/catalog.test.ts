import { describe, expect, it } from 'vitest';

import {
  CATEGORY_SEEDS,
  EXPERT_SEEDS,
  formatRate,
  initialsFor,
  languageLabel,
  skillLabel,
} from './catalog';

/**
 * The seed is rendered as if it were real, so its shape is pinned.
 *
 * These run without an emulator, which is the only reason they run at all on a
 * build machine. They catch the failures that produce a plausible-looking card
 * that is wrong: a rating outside the star range, a skill key outside the
 * taxonomy, or a missing rate rendering as NaN.
 */
describe('category seeds', () => {
  it('matches the web and database key set', () => {
    const keys = CATEGORY_SEEDS.map((category) => category.key);
    expect(keys).toEqual([
      'AI_TECHNOLOGY',
      'CAREER_EDUCATION',
      'HOME_SERVICES',
      'AUTO',
      'FASHION_INTERIOR',
    ]);
  });

  it('every category has a title and a glyph', () => {
    for (const category of CATEGORY_SEEDS) {
      expect(category.title.trim().length, category.key).toBeGreaterThan(0);
      expect(category.glyph.trim().length, category.key).toBeGreaterThan(0);
    }
  });
});

describe('expert seeds', () => {
  it('has at least one available expert to show', () => {
    expect(EXPERT_SEEDS.some((expert) => expert.availableNow)).toBe(true);
  });

  it('ids are unique', () => {
    const ids = EXPERT_SEEDS.map((expert) => expert.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('ratings and rates stay in range', () => {
    for (const expert of EXPERT_SEEDS) {
      expect(expert.rating, expert.id).toBeGreaterThanOrEqual(0);
      expect(expert.rating, expert.id).toBeLessThanOrEqual(5);
      expect(expert.repeatRate, expert.id).toBeGreaterThanOrEqual(0);
      expect(expert.repeatRate, expert.id).toBeLessThanOrEqual(1);
      expect(expert.rates.IN, expert.id).toBeGreaterThan(0);
      expect(expert.rates.SG, expert.id).toBeGreaterThan(0);
    }
  });

  it('every skill key has a display label', () => {
    for (const expert of EXPERT_SEEDS) {
      for (const skill of expert.skills) {
        expect(skillLabel(skill), skill).not.toBe(skill);
      }
    }
  });
});

describe('formatRate', () => {
  it('divides minor units exactly once and uses the market symbol', () => {
    // ₹20.00 /min is stored as 2000 paise; S$0.50/min as 50 cents.
    expect(formatRate(2000, 'INR')).toBe('₹20');
    expect(formatRate(50, 'SGD')).toBe('S$0.50');
  });

  it('never returns NaN for a zero rate', () => {
    expect(formatRate(0, 'INR')).toBe('₹0');
  });
});

describe('initialsFor', () => {
  it('derives two letters from a full name', () => {
    const expert = EXPERT_SEEDS[0];
    expect(expert).toBeDefined();
    if (expert) expect(initialsFor(expert)).toMatch(/^[A-Z]{1,2}$/);
  });
});

describe('languageLabel', () => {
  it('falls back to the code for an unmapped language', () => {
    expect(languageLabel('xx')).toBe('xx');
    expect(languageLabel('te')).toBe('Telugu');
  });
});
