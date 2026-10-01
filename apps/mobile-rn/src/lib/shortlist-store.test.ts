import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  __resetShortlistStore,
  getServerSnapshot,
  getSnapshot,
  storeClear,
  storeClearRejection,
  storeRemove,
  storeToggle,
  subscribe,
} from './shortlist-store';
import type { ShortlistEntry } from './shortlist';

/**
 * The RN store has a narrower surface than the web store because the platform
 * took persistence away: no localStorage, so no hydration, no read-twice worries,
 * and every write reports persisted true (the seam returns true until
 * AsyncStorage makes it meaningful). What is left to test is the behaviour the
 * components actually depend on — mutation helpers, subscriber notification, and
 * the refusal report.
 */

function entry(id: string, over: Partial<ShortlistEntry> = {}): ShortlistEntry {
  return {
    id,
    name: `Expert ${id}`,
    headline: 'headline',
    rating: 4.5,
    pricePerMinuteMinor: 2000,
    currency: 'INR',
    availableNow: true,
    rank: 1,
    reasons: ['reason'],
    ...over,
  };
}

describe('shortlist store (RN)', () => {
  beforeEach(() => {
    __resetShortlistStore();
  });

  afterEach(() => {
    __resetShortlistStore();
  });

  it('starts empty and ready, because memory needs no hydration', () => {
    expect(getServerSnapshot()).toEqual({
      entries: [],
      ready: true,
      persisted: null,
      rejected: false,
    });
    expect(getSnapshot()).toEqual(getServerSnapshot());
  });

  it('is ready immediately and does not need a subscriber to populate', () => {
    // The web store reads `localStorage` on first subscribe, so a subscription is
    // what triggers hydration there. The RN store has nothing to read — the
    // snapshot is already correct, and `useSyncExternalStore` sees it on the first
    // render without needing a notification.
    expect(getSnapshot().ready).toBe(true);

    const seen: number[] = [];
    const unsubscribe = subscribe(() => seen.push(getSnapshot().entries.length));
    // Subscribing alone fires nothing; the first event is the first mutation.
    expect(seen).toEqual([]);
    storeToggle(entry('a'));
    expect(seen).toEqual([1]);
    unsubscribe();
  });

  it('notifies every subscriber on a toggle and stops after unsubscribe', () => {
    const first: number[] = [];
    const second: number[] = [];
    const un1 = subscribe(() => first.push(getSnapshot().entries.length));
    const un2 = subscribe(() => second.push(getSnapshot().entries.length));

    const before = first.length;
    storeToggle(entry('a'));
    expect(getSnapshot().entries).toHaveLength(1);
    expect(first.length).toBeGreaterThan(before);
    expect(second.length).toBeGreaterThan(0);

    un1();
    un2();

    const countAtUnsubscribe = second.length;
    storeToggle(entry('b'));
    // The list still changes for the next reader; the removed listeners just do
    // not hear about it.
    expect(getSnapshot().entries).toHaveLength(2);
    expect(second).toHaveLength(countAtUnsubscribe);
  });

  it('toggles against the list at call time, not as last rendered', () => {
    // Two adds with no re-render in between. The old effect-based version read
    // `entries` from a closure here and the second add would overwrite the first.
    subscribe(() => undefined);
    storeToggle(entry('a'));
    storeToggle(entry('b'));
    expect(getSnapshot().entries.map((e) => e.id)).toEqual(['a', 'b']);
  });

  it('reports a refused toggle and clears the notice on the next successful one', () => {
    subscribe(() => undefined);
    storeToggle(entry('a'));
    storeToggle(entry('b'));
    storeToggle(entry('c'));
    expect(getSnapshot().entries).toHaveLength(3);

    storeToggle(entry('d'));
    expect(getSnapshot().rejected).toBe(true);
    expect(getSnapshot().entries).toHaveLength(3);

    storeClearRejection();
    expect(getSnapshot().rejected).toBe(false);

    // Removing makes room, and the removal itself clears the notice.
    storeRemove('c');
    expect(getSnapshot().entries).toHaveLength(2);
    expect(getSnapshot().rejected).toBe(false);

    storeToggle(entry('d'));
    expect(getSnapshot().entries).toHaveLength(3);
    expect(getSnapshot().rejected).toBe(false);
  });

  it('clears the list entirely', () => {
    subscribe(() => undefined);
    storeToggle(entry('a'));
    storeToggle(entry('b'));
    storeClear();
    expect(getSnapshot().entries).toEqual([]);
  });

  it('reports persisted true once a write has happened, and null before that', () => {
    // Memory is the source of truth, so a write always lands. The seam returning
    // true is the truth the UI can display: the list is safe for this session.
    subscribe(() => undefined);
    expect(getSnapshot().persisted).toBeNull();

    storeToggle(entry('a'));
    expect(getSnapshot().persisted).toBe(true);
    expect(getSnapshot().entries).toHaveLength(1);
  });
});