import { describe, expect, it } from 'vitest';

import { parseCategoryTree } from './catalog';
import { parseExpertPage, seedExpertList } from './experts-api';

/**
 * Contract tests for the two browse parsers.
 *
 * These are the checks that fail when the backend and the web app drift, and
 * they need no service running: parsing is pure, fetching is not. That split is
 * deliberate — the failure mode this guards against is a silently empty page,
 * and a test that only runs when the backend is up is a test that does not run.
 */

/** The envelope `ApiResponse.ok` produces. */
const envelope = (data: unknown): unknown => ({ success: true, data });

describe('parseCategoryTree', () => {
  it('parses categories, subcategories and services', () => {
    const tree = parseCategoryTree(
      envelope([
        {
          id: 'cat-1',
          key: 'HOME_SERVICES',
          name: 'Home Services',
          icon: 'wrench',
          requires_verification: true,
          is_regulated: false,
          subcategories: [
            {
              id: 'sub-1',
              key: 'ELECTRICAL',
              name: 'Electrical',
              services: [
                { id: 'svc-1', key: 'wiring', name: 'Wiring', requires_onsite: true },
              ],
            },
          ],
        },
      ]),
    );

    expect(tree).toHaveLength(1);
    expect(tree[0]).toMatchObject({
      id: 'cat-1',
      key: 'HOME_SERVICES',
      name: 'Home Services',
      icon: 'wrench',
      requiresVerification: true,
      fromSeed: false,
    });
    expect(tree[0]?.subcategories[0]).toMatchObject({
      key: 'ELECTRICAL',
      services: [{ key: 'wiring', name: 'Wiring', requiresOnsite: true }],
    });
  });

  it('drops a category with no key rather than throwing', () => {
    // One malformed row must not take down a browse page. The category is
    // unusable — it cannot be linked to — so it is dropped, not repaired.
    const tree = parseCategoryTree(envelope([{ id: 'cat-1' }, { id: 'cat-2', key: 'AUTO' }]));

    expect(tree.map((category) => category.key)).toEqual(['AUTO']);
  });

  it('returns nothing for a body that is not the expected envelope', () => {
    expect(parseCategoryTree(null)).toEqual([]);
    expect(parseCategoryTree({ detail: 'nope' })).toEqual([]);
    expect(parseCategoryTree(envelope('not-an-array'))).toEqual([]);
  });

  it('falls back to the key when a category has no translated name', () => {
    // A missing translation renders as the key, which is visibly wrong. An empty
    // name renders as a nameless card, which is invisibly wrong.
    const tree = parseCategoryTree(envelope([{ id: 'cat-1', key: 'AUTO' }]));

    expect(tree[0]?.name).toBe('AUTO');
  });
});

describe('parseExpertPage', () => {
  const row = {
    expert_id: 'e-1',
    name: 'Suresh Kumar',
    headline: 'Licensed electrician',
    skills: [{ skill_id: 's-1', key: 'electrical', name: 'Electrical', proficiency_level: 5 }],
    languages: ['en', 'te'],
    currency: 'INR',
    price_per_minute_minor: 900,
    rating_avg: 4.7,
    rating_count: 512,
    // The backend reports both of these as percentages, not fractions.
    response_rate: 96,
    repeat_customer_rate: 44,
    completed_consultations: 512,
    available_now: true,
    trust_score: 93.34,
  };

  it('maps a search row onto the card shape', () => {
    const experts = parseExpertPage(envelope({ experts: [row], limit: 20, offset: 0 }));

    expect(experts).toHaveLength(1);
    expect(experts[0]).toMatchObject({
      id: 'e-1',
      name: 'Suresh Kumar',
      headline: 'Licensed electrician',
      skills: ['electrical'],
      languages: ['en', 'te'],
      rating: 4.7,
      sessions: 512,
      // Normalised to a fraction, because the card multiplies by 100.
      repeatRate: 0.44,
      availableNow: true,
      trust: { responseRate: 0.96 },
    });
  });

  it('does not render a percentage as a fraction of itself', () => {
    // The bug this pins: `response_rate` arrives as 96, the card prints
    // `responseRate * 100` percent, and without the division a 96% rate is shown
    // as 9600%. It is a one-character fix with a spectacular failure mode.
    const [expert] = parseExpertPage(envelope({ experts: [row] }));

    expect(expert?.trust.responseRate).toBeLessThanOrEqual(1);
    expect(expert?.repeatRate).toBeLessThanOrEqual(1);
  });

  it('prices in the currency the backend reported', () => {
    // The rate is a number and the currency is a string; the card must not
    // decide which market it is in.
    const [india] = parseExpertPage(envelope({ experts: [row] }));
    expect(india?.rates.IN).toBe(900);
    expect(india?.rates.SG).toBe(0);

    const [singapore] = parseExpertPage(
      envelope({ experts: [{ ...row, currency: 'SGD', price_per_minute_minor: 50 }] }),
    );
    expect(singapore?.rates.SG).toBe(50);
  });

  it('marks a listed expert verified, because the query only returns verified ones', () => {
    // The search filters on status ACTIVE, verification_status VERIFIED and a
    // non-null profile_published_at, so this is derived, not optimistic.
    const [expert] = parseExpertPage(envelope({ experts: [row] }));

    expect(expert?.trust.identityVerified).toBe(true);
    expect(expert?.trust.qualificationVerified).toBe(true);
  });

  it('drops a row with no id instead of rendering a card keyed on nothing', () => {
    const experts = parseExpertPage(envelope({ experts: [{ name: 'Ghost' }, row] }));

    expect(experts.map((expert) => expert.id)).toEqual(['e-1']);
  });

  it('returns nothing for a body that is not the expected envelope', () => {
    expect(parseExpertPage(null)).toEqual([]);
    expect(parseExpertPage(envelope({ experts: 'nope' }))).toEqual([]);
  });
});

describe('seedExpertList', () => {
  it('orders available experts first, then by rating', () => {
    // The fallback list must not be ordered differently from the API's, or the
    // page changes character depending on whether the backend answered.
    const seeds = seedExpertList(6);

    expect(seeds.length).toBeGreaterThan(0);
    for (let index = 1; index < seeds.length; index += 1) {
      const previous = seeds[index - 1];
      const current = seeds[index];
      if (previous === undefined || current === undefined) continue;
      if (previous.availableNow === current.availableNow) {
        expect(previous.rating).toBeGreaterThanOrEqual(current.rating);
      } else {
        expect(previous.availableNow).toBe(true);
      }
    }
  });

  it('respects the limit', () => {
    expect(seedExpertList(2)).toHaveLength(2);
  });
});
