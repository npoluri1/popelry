import { describe, expect, it } from 'vitest';

import { EXPERT_SEEDS, availableExperts, initialsFor, languageLabel, skillLabel } from './experts';
import { MARKETS } from './market';

/**
 * The expert seed is rendered as if it were real, so its shape is pinned.
 *
 * The failures worth catching are the ones that produce a card that looks
 * plausible but is wrong: a rating outside the star range, a skill key that is
 * not in the taxonomy (so the matching engine could never match it), or an
 * expert marked available with no rate to show.
 */
describe('expert seeds', () => {
  it('every expert has the fields a card needs', () => {
    for (const expert of EXPERT_SEEDS) {
      expect(expert.id, expert.id).toMatch(/^exp_[a-z]+$/);
      expect(expert.name.trim().length, expert.id).toBeGreaterThan(0);
      expect(expert.headline.trim().length, expert.id).toBeGreaterThan(0);
      expect(expert.skills.length, expert.id).toBeGreaterThan(0);
      expect(expert.languages.length, expert.id).toBeGreaterThan(0);
    }
  });

  it('ids are unique', () => {
    const ids = EXPERT_SEEDS.map((expert) => expert.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('ratings sit in the star range and repeat rates are proportions', () => {
    for (const expert of EXPERT_SEEDS) {
      expect(expert.rating, expert.id).toBeGreaterThanOrEqual(0);
      expect(expert.rating, expert.id).toBeLessThanOrEqual(5);
      expect(expert.repeatRate, expert.id).toBeGreaterThanOrEqual(0);
      expect(expert.repeatRate, expert.id).toBeLessThanOrEqual(1);
      expect(expert.trust.responseRate, expert.id).toBeGreaterThanOrEqual(0);
      expect(expert.trust.responseRate, expert.id).toBeLessThanOrEqual(1);
      expect(Number.isInteger(expert.sessions), expert.id).toBe(true);
    }
  });

  it('every expert is priced in every market, in integer minor units', () => {
    // A missing rate renders as NaN or "$0" on the card, which is worse than a
    // wrong number because it looks like a deliberate one.
    for (const expert of EXPERT_SEEDS) {
      for (const market of Object.values(MARKETS)) {
        const rate = expert.rates[market.code];
        expect(rate, `${expert.id}/${market.code}`).toBeTypeOf('number');
        expect(Number.isInteger(rate), `${expert.id}/${market.code}`).toBe(true);
        expect(rate, `${expert.id}/${market.code}`).toBeGreaterThan(0);
      }
    }
  });

  it('every skill key has a display label', () => {
    // An unmapped key falls back to the raw key, which would put "llm_agents"
    // on a customer-facing card.
    for (const expert of EXPERT_SEEDS) {
      for (const skill of expert.skills) {
        expect(skillLabel(skill), skill).not.toBe(skill);
      }
    }
  });
});

describe('availableExperts', () => {
  it('puts available experts first', () => {
    const ordered = availableExperts();
    const firstUnavailable = ordered.findIndex((expert) => !expert.availableNow);
    const lastAvailable = ordered.map((e) => e.availableNow).lastIndexOf(true);

    if (firstUnavailable !== -1) {
      expect(lastAvailable).toBeLessThan(firstUnavailable);
    }
  });

  it('orders by rating within the available group', () => {
    const available = availableExperts().filter((expert) => expert.availableNow);
    for (let i = 1; i < available.length; i += 1) {
      const previous = available[i - 1];
      const current = available[i];
      if (previous && current) {
        expect(previous.rating).toBeGreaterThanOrEqual(current.rating);
      }
    }
  });

  it('respects the limit', () => {
    expect(availableExperts(2)).toHaveLength(2);
    expect(availableExperts(999).length).toBeLessThanOrEqual(EXPERT_SEEDS.length);
  });

  it('does not mutate the seed array', () => {
    // `availableExperts` sorts. Sorting the exported constant in place would
    // reorder the source list for every later caller in the same process.
    const before = EXPERT_SEEDS.map((expert) => expert.id);
    availableExperts();
    expect(EXPERT_SEEDS.map((expert) => expert.id)).toEqual(before);
  });
});

describe('display helpers', () => {
  it('derives two-letter initials', () => {
    const expert = EXPERT_SEEDS[0];
    expect(expert).toBeDefined();
    if (expert) expect(initialsFor(expert)).toMatch(/^[A-Z]{1,2}$/);
  });

  it('falls back to the key when a label is missing', () => {
    expect(skillLabel('not_a_real_skill')).toBe('not_a_real_skill');
    expect(languageLabel('xx')).toBe('xx');
  });
});
