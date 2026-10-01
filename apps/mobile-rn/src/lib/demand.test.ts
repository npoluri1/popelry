import { describe, expect, it } from 'vitest';

import {
  DEMAND_QUEUE_LIMIT,
  aggregateDemand,
  buildDemandRequest,
  demandFingerprint,
  enqueueDemand,
  isStrongSignal,
  radarSize,
  readDemandQueue,
  serialiseDemandQueue,
  type DemandRecord,
} from './demand';

const request = (overrides: Partial<Parameters<typeof buildDemandRequest>[0]> = {}) =>
  buildDemandRequest({
    text: 'My air conditioner is not cooling and the compressor clicks.',
    categoryKey: 'HOME_SERVICES',
    skills: ['air_conditioning'],
    city: 'Hyderabad',
    countryCode: 'IN',
    locale: 'en',
    channel: 'mobile',
    urgency: 'HIGH',
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  });

/**
 * Ported from the web client's `demand.test.ts`. The mobile client and the web
 * client capture the same signal through the same pure functions, so the radar
 * reads one shape of record no matter which client saw the request. The only
 * difference from the web suite is the channel field on the test fixtures.
 */
describe('buildDemandRequest', () => {
  it('captures a request with classification attached', () => {
    const captured = request();
    expect(captured?.skills).toEqual(['air_conditioning']);
    expect(captured?.city).toBe('Hyderabad');
  });

  it('refuses a capture with no text, which carries no recruitment signal', () => {
    // "Someone wants electrical work" is not a job description. The words are the
    // whole value of the capture.
    expect(request({ text: '   ' })).toBeNull();
  });

  it('refuses a capture with an unusable country code, so markets never merge', () => {
    expect(request({ countryCode: 'IND' })).toBeNull();
    expect(request({ countryCode: '' })).toBeNull();
  });

  it('normalises the country code rather than rejecting lowercase', () => {
    expect(request({ countryCode: 'sg' })?.countryCode).toBe('SG');
  });

  it('accepts an unclassified request, which is the most interesting signal there is', () => {
    // A request the classifier could not place marks the edge of what the platform
    // can do, which is exactly where the next expert should come from.
    const captured = request({ categoryKey: null, skills: [] });
    expect(captured).not.toBeNull();
    expect(captured?.skills).toEqual([]);
  });

  it('de-duplicates repeated skills', () => {
    const captured = request({ skills: ['plumbing', 'plumbing', 'plumbing'] });
    expect(captured?.skills).toEqual(['plumbing']);
  });
});

describe('demandFingerprint', () => {
  const base = {
    text: 'The tap in my kitchen drips',
    categoryKey: 'HOME_SERVICES',
    skills: ['plumbing'],
    city: 'Chennai',
    countryCode: 'IN',
    locale: 'en',
    channel: 'mobile' as const,
    urgency: 'NORMAL',
  };

  it('is stable for the same content', () => {
    expect(demandFingerprint(base)).toBe(demandFingerprint({ ...base }));
  });

  it('ignores skill order, so the same problem is not two signals', () => {
    expect(demandFingerprint({ ...base, skills: ['a', 'b'] })).toBe(
      demandFingerprint({ ...base, skills: ['b', 'a'] }),
    );
  });

  it('distinguishes different problems', () => {
    expect(demandFingerprint(base)).not.toBe(demandFingerprint({ ...base, city: 'Pune' }));
  });

  it('ignores the timestamp, which is the whole point', () => {
    // `buildDemandRequest` already excludes nothing, so the only thing that must
    // not move the fingerprint is `createdAt` — a capture has to be recognised as
    // the same request no matter when it was re-sent.
    const captured = request();
    const later = request({ createdAt: '2026-06-01T00:00:00.000Z' });
    expect(demandFingerprint(captured!)).toBe(demandFingerprint(later!));
  });
});

describe('enqueueDemand', () => {
  it('does not double-count one customer describing the same problem twice', () => {
    // This is the difference between a demand signal and a duplicate counter. A
    // radar that counts captures gets its recruitment decisions made by whoever
    // complains loudest.
    const first = enqueueDemand([], request()!);
    const second = enqueueDemand(first, request({ createdAt: '2026-02-02T00:00:00.000Z' })!);
    expect(second).toHaveLength(1);
  });

  it('keeps the newest capture first', () => {
    const first = enqueueDemand([], request()!);
    const second = enqueueDemand(first, request({ text: 'Different problem entirely' })!);
    expect(second[0]?.text).toBe('Different problem entirely');
  });

  it('caps the queue', () => {
    let queue: DemandRecord[] = [];
    for (let index = 0; index < DEMAND_QUEUE_LIMIT + 10; index += 1) {
      queue = enqueueDemand(queue, request({ text: `Problem number ${index}` })!);
    }
    expect(queue).toHaveLength(DEMAND_QUEUE_LIMIT);
  });
});

describe('aggregateDemand', () => {
  const capture = (
    text: string,
    skills: string[],
    options: { city?: string | null; categoryKey?: string | null; urgency?: string | null } = {},
  ) =>
    buildDemandRequest({
      text,
      skills,
      city: options.city === undefined ? 'Hyderabad' : options.city,
      categoryKey: options.categoryKey === undefined ? 'HOME_SERVICES' : options.categoryKey,
      countryCode: 'IN',
      locale: 'en',
      channel: 'mobile',
      urgency: options.urgency === undefined ? 'NORMAL' : options.urgency,
      createdAt: '2026-01-01T00:00:00.000Z',
    })!;

  it('counts distinct customers, not captures', () => {
    const a = enqueueDemand([], capture('Leaking tap in the kitchen', ['plumbing'], { city: 'Hyderabad' }));
    const b = enqueueDemand(a, capture('Leaking tap upstairs', ['plumbing'], { city: 'Pune' }));
    const signals = aggregateDemand(b);
    expect(signals).toHaveLength(1);
    expect(signals[0]?.count).toBe(2);
  });

  it('treats two captures from one city as one customer', () => {
    const a = enqueueDemand([], capture('Leaking tap in the kitchen', ['plumbing'], { city: 'Hyderabad' }));
    const b = enqueueDemand(a, capture('Leaking tap in the bathroom', ['plumbing'], { city: 'Hyderabad' }));
    expect(aggregateDemand(b)[0]?.count).toBe(1);
  });

  it('counts an unresolved location once for its country', () => {
    const a = enqueueDemand([], capture('Leaking tap in the kitchen', ['plumbing'], { city: null }));
    const b = enqueueDemand(a, capture('Leaking tap upstairs', ['plumbing'], { city: null }));
    expect(aggregateDemand(b)[0]?.count).toBe(1);
  });

  it('sorts the most wanted skill first', () => {
    let queue = enqueueDemand([], capture('Tap drips', ['plumbing'], { city: 'Hyderabad' }));
    queue = enqueueDemand(queue, capture('Socket sparking', ['electrical'], { city: 'Pune' }));
    queue = enqueueDemand(queue, capture('Socket loose', ['electrical'], { city: 'Chennai' }));

    const signals = aggregateDemand(queue);
    expect(signals[0]?.key).toBe('electrical');
    expect(signals[0]?.count).toBe(2);
  });

  it('promotes the most urgent signal at equal demand', () => {
    let queue = enqueueDemand([], capture('No heat at all', ['heating'], { city: 'A', urgency: 'LOW' }));
    queue = enqueueDemand(queue, capture('Smoke from the boiler', ['heating'], { city: 'B', urgency: 'CRITICAL' }));
    const signal = aggregateDemand(queue)[0];
    expect(signal?.count).toBe(2);
    expect(signal?.peakUrgency).toBe('CRITICAL');
  });

  it('does not put the same traffic on the radar twice as skill and category', () => {
    const queue = enqueueDemand([], capture('Tap drips', ['plumbing']));
    const dimensions = aggregateDemand(queue).map((signal) => signal.dimension);
    expect(dimensions).toContain('skill');
    // A category bar is a fallback for traffic with no skill signal, never a
    // second opinion on traffic that already has one.
    expect(dimensions.filter((dimension) => dimension === 'category')).toHaveLength(0);
  });

  it('surfaces a category for an unclassified request', () => {
    const queue = enqueueDemand([], capture('Something nobody has ever seen', [], { categoryKey: 'AUTO' }));
    const signals = aggregateDemand(queue);
    expect(signals).toHaveLength(1);
    expect(signals[0]?.dimension).toBe('category');
    expect(signals[0]?.key).toBe('AUTO');
  });

  it('keeps an unrecognised urgency rather than rewriting it to NORMAL', () => {
    // The server owns urgency. Silently downgrading an unknown level would
    // under-rank it; the classifier may add one tomorrow.
    const queue = enqueueDemand([], capture('Odd request', ['plumbing'], { urgency: 'SOMEDAY' }));
    expect(aggregateDemand(queue)[0]?.peakUrgency).toBe('SOMEDAY');
  });

  it('returns nothing for an empty queue rather than throwing', () => {
    expect(aggregateDemand([])).toEqual([]);
  });
});

describe('isStrongSignal', () => {
  it('treats one customer as information, not a recruitment trigger', () => {
    const queue = enqueueDemand(
      [],
      request({ text: 'One person, one problem', city: 'Hyderabad' })!,
    );
    expect(isStrongSignal(aggregateDemand(queue)[0]!)).toBe(false);
  });

  it('treats two customers in two cities as actionable', () => {
    let queue = enqueueDemand([], request({ text: 'First ask', city: 'Hyderabad' })!);
    queue = enqueueDemand(queue, request({ text: 'Second ask', city: 'Pune' })!);
    expect(isStrongSignal(aggregateDemand(queue)[0]!)).toBe(true);
  });
});

describe('radarSize', () => {
  it('counts distinct customers across the whole queue', () => {
    let queue = enqueueDemand([], request({ text: 'One', city: 'Hyderabad' })!);
    queue = enqueueDemand(queue, request({ text: 'Two', city: 'Hyderabad' })!);
    queue = enqueueDemand(queue, request({ text: 'Three', city: 'Pune' })!);
    expect(radarSize(queue)).toBe(2);
  });
});

describe('readDemandQueue', () => {
  it('round-trips a queue', () => {
    const queue = enqueueDemand([], request()!);
    expect(readDemandQueue(serialiseDemandQueue(queue))).toEqual(queue);
  });

  it('returns an empty queue on corrupt input rather than throwing', () => {
    expect(readDemandQueue('{broken')).toEqual([]);
    expect(readDemandQueue('null')).toEqual([]);
    expect(readDemandQueue('{"a":1}')).toEqual([]);
    expect(readDemandQueue(null)).toEqual([]);
    expect(readDemandQueue('x'.repeat(70_000))).toEqual([]);
  });

  it('drops a record with no text', () => {
    const raw = JSON.stringify([{ id: 'dm_1', text: '' }, ...enqueueDemand([], request()!)]);
    expect(readDemandQueue(raw)).toHaveLength(1);
  });
});