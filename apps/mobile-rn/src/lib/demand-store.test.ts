import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  __resetDemandStore,
  getServerSnapshot,
  getSnapshot,
  selectRadar,
  storeCapture,
  storeClear,
  subscribe,
  type DemandInput,
} from './demand-store';

/**
 * The demand store wraps the pure queue logic with the app's memory-backed copy
 * and its subscribe surface. Because there is no persistence to hydrate, the
 * interesting behaviour to pin is which captures the store actually keeps and
 * what the radar reads from them.
 */

const captureInput = (overrides: Partial<DemandInput> = {}): DemandInput => ({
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

describe('demand store (RN)', () => {
  beforeEach(() => {
    __resetDemandStore();
  });

  afterEach(() => {
    __resetDemandStore();
  });

  it('starts empty and ready, because memory needs no hydration', () => {
    expect(getServerSnapshot()).toEqual({ queue: [], ready: true, persisted: null });
    expect(getSnapshot()).toEqual(getServerSnapshot());
  });

  it('captures a request and tells the caller it was kept', () => {
    subscribe(() => undefined);
    const kept = storeCapture(captureInput());
    expect(kept).toBe(true);
    expect(getSnapshot().queue).toHaveLength(1);
    expect(getSnapshot().persisted).toBe(true);
  });

  it('notifies subscribers on a capture', () => {
    const seen: number[] = [];
    const unsubscribe = subscribe(() => seen.push(getSnapshot().queue.length));
    storeCapture(captureInput());
    expect(seen.at(-1)).toBe(1);
    unsubscribe();
  });

  it('refuses a capture with no words, which carries no signal', () => {
    subscribe(() => undefined);
    expect(storeCapture(captureInput({ text: '   ' }))).toBe(false);
    expect(getSnapshot().queue).toEqual([]);
  });

  it('does not double-count a repeat capture of the same problem', () => {
    subscribe(() => undefined);
    const first = storeCapture(captureInput());
    const second = storeCapture(captureInput({ createdAt: '2026-02-02T00:00:00.000Z' }));
    expect(first).toBe(true);
    // Not kept, and reported honestly: nothing new entered the queue.
    expect(second).toBe(false);
    expect(getSnapshot().queue).toHaveLength(1);
  });

  it('keeps a different problem as a separate capture', () => {
    subscribe(() => undefined);
    storeCapture(captureInput());
    storeCapture(captureInput({ text: 'The tap in my kitchen drips', skills: ['plumbing'] }));
    expect(getSnapshot().queue).toHaveLength(2);
  });

  it('clears the whole queue', () => {
    subscribe(() => undefined);
    storeCapture(captureInput());
    storeClear();
    expect(getSnapshot().queue).toEqual([]);
  });

  it('computes the radar from the captured queue', () => {
    subscribe(() => undefined);
    storeCapture(captureInput({ text: 'Tap drips', skills: ['plumbing'], city: 'Hyderabad' }));
    storeCapture(captureInput({ text: 'Tap leaks', skills: ['plumbing'], city: 'Pune' }));

    const radar = selectRadar();
    expect(radar.people).toBe(2);
    expect(radar.signals[0]?.key).toBe('plumbing');
    expect(radar.signals[0]?.count).toBe(2);
    expect(radar.strongest?.key).toBe('plumbing');
  });

  it('reports no strong signal while demand is only one customer', () => {
    subscribe(() => undefined);
    storeCapture(captureInput({ text: 'One person, one problem', city: 'Hyderabad' }));
    const radar = selectRadar();
    expect(radar.signals).toHaveLength(1);
    expect(radar.strongest).toBeNull();
  });
});