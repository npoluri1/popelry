import { describe, expect, it } from 'vitest';

import { nextAvailableSlots, parseAvailability, parseExpertProfile } from './expert-profile';

const envelope = (data: unknown) => ({ success: true, data });

/**
 * The two contract shapes this parser has to survive.
 *
 * `ExpertCard` (search) and `Expert` (profile) disagree on `expert_id`/`id` and
 * `name`/`display_name`. Both are accepted, and both are pinned here, because the
 * failure mode is silent: a parser that only knows one of them returns `null` for
 * a perfectly good profile and the page shows a 404 for an expert who exists.
 */
describe('parseExpertProfile', () => {
  const card = {
    expert_id: 'exp_1',
    name: 'Aarav Menon',
    headline: 'Applied AI',
    country_code: 'IN',
    skills: [{ key: 'python' }, { key: 'machine_learning' }],
    languages: ['en', 'hi'],
    rating_avg: 4.9,
    completed_consultations: 412,
    currency: 'INR',
    price_per_minute_minor: 2000,
    available_now: true,
    response_rate: 96,
    repeat_customer_rate: 71,
  };

  it('accepts the search-row shape', () => {
    const profile = parseExpertProfile(envelope(card));
    expect(profile?.id).toBe('exp_1');
    expect(profile?.name).toBe('Aarav Menon');
    expect(profile?.skills).toEqual(['python', 'machine_learning']);
  });

  it('accepts the profile shape', () => {
    const profile = parseExpertProfile(
      envelope({ id: 'exp_1', display_name: 'Aarav Menon', rating: 4.9, trust_score: { identity_verified: true } }),
    );
    expect(profile?.id).toBe('exp_1');
    expect(profile?.name).toBe('Aarav Menon');
  });

  it('converts the backend’s 0-100 rates to 0-1 once, here', () => {
    // The specific regression this guards: a 96% response rate printed as 9600%
    // because the division lived in four components and someone removed one.
    const profile = parseExpertProfile(envelope(card));
    expect(profile?.responseRate).toBeCloseTo(0.96);
    expect(profile?.repeatRate).toBeCloseTo(0.71);
  });

  it('renders a percent trust component without scaling it again', () => {
    const profile = parseExpertProfile(
      envelope({ id: 'e', display_name: 'E', trust_score: { response_rate: 96, cancellation_rate: 4 } }),
    );
    expect(profile?.trustComponents.find((c) => c.key === 'response_rate')?.display).toBe('96%');
    expect(profile?.trustComponents.find((c) => c.key === 'cancellation_rate')?.display).toBe('4%');
  });

  it('reads a bare numeric trust score as the composite with no invented parts', () => {
    const profile = parseExpertProfile(envelope({ id: 'e', display_name: 'E', trust_score: 87 }));
    expect(profile?.trustScore).toBe(87);
    expect(profile?.trustComponents).toEqual([]);
  });

  it('prices only the market the expert is priced in', () => {
    // The other market is zero, never a converted guess. A wrong conversion is
    // worse than an absent one, because the customer pays the wrong number.
    expect(parseExpertProfile(envelope(card))?.rates).toEqual({ IN: 2000, SG: 0 });
    expect(
      parseExpertProfile(envelope({ id: 'e', display_name: 'E', currency: 'SGD', price_per_minute_minor: 50 }))
        ?.rates,
    ).toEqual({ IN: 0, SG: 50 });
  });

  it('returns null for a row with no id, because it could never be linked to', () => {
    expect(parseExpertProfile(envelope({ name: 'Nameless' }))).toBeNull();
  });

  it('survives a payload of the wrong shape entirely', () => {
    expect(parseExpertProfile(null)).toBeNull();
    expect(parseExpertProfile('nope')).toBeNull();
    expect(parseExpertProfile(envelope('nope'))).toBeNull();
    expect(parseExpertProfile({})).toBeNull();
  });

  it('degrades a nameless expert to a label rather than dropping the row', () => {
    expect(parseExpertProfile(envelope({ id: 'e' }))?.name).toBe('Expert');
  });

  it('accepts an unwrapped row, so the parser is not coupled to the envelope', () => {
    expect(parseExpertProfile({ expert_id: 'exp_9', name: 'Direct' })?.id).toBe('exp_9');
  });
});

describe('parseAvailability', () => {
  const now = Date.now();
  const future = new Date(now + 3_600_000).toISOString();
  const past = new Date(now - 3_600_000).toISOString();

  it('reads slots from the documented envelope', () => {
    const slots = parseAvailability(envelope({ slots: [{ start: future, end: future, available: true }] }));
    expect(slots).toHaveLength(1);
  });

  it('reads a bare array too, since the envelope is not pinned down', () => {
    const slots = parseAvailability(envelope([{ start: future, available: true }]));
    expect(slots).toHaveLength(1);
  });

  it('hides a window that has already closed', () => {
    // Offering a slot the customer then cannot book is worse than showing fewer.
    expect(parseAvailability(envelope({ slots: [{ start: past, available: true }] }))).toEqual([]);
  });

  it('drops a slot with no parseable start rather than showing an unbookable one', () => {
    expect(parseAvailability(envelope({ slots: [{ available: true }] }))).toEqual([]);
  });

  it('returns an empty list for a malformed payload', () => {
    expect(parseAvailability(envelope('nope'))).toEqual([]);
    expect(parseAvailability(null)).toEqual([]);
  });
});

describe('nextAvailableSlots', () => {
  const from = Date.parse('2026-01-01T00:00:00.000Z');
  const slot = (hours: number, available = true) => ({
    start: new Date(from + hours * 3_600_000).toISOString(),
    end: new Date(from + (hours + 1) * 3_600_000).toISOString(),
    available,
  });

  it('returns the first N the server sent, in the server’s order', () => {
    const slots = [slot(1), slot(2), slot(3), slot(4)];
    expect(nextAvailableSlots(slots, 2, from).map((s) => s.start)).toEqual([slot(1).start, slot(2).start]);
  });

  it('skips a slot the server marked unavailable', () => {
    const slots = [slot(1, false), slot(2), slot(3)];
    expect(nextAvailableSlots(slots, 1, from)).toHaveLength(1);
    expect(nextAvailableSlots(slots, 1, from)[0]?.start).toBe(slot(2).start);
  });

  it('never invents, merges or shifts a slot to fill a gap', () => {
    // If the server returned one slot at 3am, that is the answer. Moving it to
    // 9am would be the client deciding availability, which is rule 1.
    const slots = [slot(3)];
    const next = nextAvailableSlots(slots, 3, from);
    expect(next).toHaveLength(1);
    expect(next[0]?.start).toBe(slot(3).start);
  });

  it('returns nothing rather than throwing on an empty list', () => {
    expect(nextAvailableSlots([], 3, from)).toEqual([]);
  });
});
