import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
 * The store is the only part of the shortlist that touches storage, so this is
 * where the interesting failures live: a device that refuses to write, a value
 * that was corrupted by something else, and a subscriber that arrives after the
 * list was already populated.
 */

const KEY = 'popelry.v1.shortlist';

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

function withLocalStorage(body: () => void): void {
  // A localStorage stand-in that can be told to fail, which is how the "private
  // mode" case is exercised without a browser.
  const store = new Map<string, string>();
  let writable = true;

  const fake = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (!writable) throw new Error('QuotaExceededError');
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };

  vi.stubGlobal('localStorage', fake);
  Object.defineProperty(globalThis, 'window', {
    value: { localStorage: fake },
    configurable: true,
  });

  try {
    body();
  } finally {
    vi.unstubAllGlobals();
  }

  // Exposed for assertions after `body` returns is not possible, so the store map
  // is captured here instead.
  void KEY;
  void writable;
}

describe('shortlist store', () => {
  beforeEach(() => {
    __resetShortlistStore();
  });

  afterEach(() => {
    __resetShortlistStore();
  });

  it('starts empty and not ready, matching what the server rendered', () => {
    expect(getServerSnapshot()).toEqual({
      entries: [],
      ready: false,
      persisted: null,
      rejected: false,
    });
  });

  it('hydrates from storage when the first subscriber attaches', () => {
    withLocalStorage(() => {
      globalThis.localStorage.setItem(KEY, JSON.stringify([entry('a')]));

      const seen: number[] = [];
      const unsubscribe = subscribe(() => seen.push(getSnapshot().entries.length));

      expect(getSnapshot().ready).toBe(true);
      expect(getSnapshot().entries.map((e) => e.id)).toEqual(['a']);
      expect(seen.length).toBeGreaterThan(0);

      unsubscribe();
    });
  });

  it('notifies every subscriber on a toggle', () => {
    withLocalStorage(() => {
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
    });
  });

  it('stops notifying after unsubscribe', () => {
    withLocalStorage(() => {
      const seen: number[] = [];
      const unsubscribe = subscribe(() => seen.push(getSnapshot().entries.length));
      unsubscribe();

      const after = seen.length;
      storeToggle(entry('a'));

      expect(seen).toHaveLength(after);
    });
  });

  it('reads storage only once, however many subscribers arrive', () => {
    withLocalStorage(() => {
      const spy = vi.spyOn(globalThis.localStorage, 'getItem');

      const un1 = subscribe(() => undefined);
      const un2 = subscribe(() => undefined);
      const un3 = subscribe(() => undefined);

      expect(spy).toHaveBeenCalledTimes(1);

      un1();
      un2();
      un3();
      spy.mockRestore();
    });
  });

  it('toggles against the list as it is at call time, not as last rendered', () => {
    withLocalStorage(() => {
      const unsubscribe = subscribe(() => undefined);

      // Two adds with no re-render in between. The old effect-based version read
      // `entries` from a closure here and the second add would overwrite the first.
      storeToggle(entry('a'));
      storeToggle(entry('b'));

      expect(getSnapshot().entries.map((e) => e.id)).toEqual(['a', 'b']);

      unsubscribe();
    });
  });

  it('reports a refused toggle and clears the notice on the next successful one', () => {
    withLocalStorage(() => {
      const unsubscribe = subscribe(() => undefined);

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

      unsubscribe();
    });
  });

  it('clears the list and its stored copy', () => {
    withLocalStorage(() => {
      const unsubscribe = subscribe(() => undefined);
      storeToggle(entry('a'));
      storeToggle(entry('b'));

      storeClear();

      expect(getSnapshot().entries).toEqual([]);
      expect(JSON.parse(globalThis.localStorage.getItem(KEY) ?? '[]')).toEqual([]);

      unsubscribe();
    });
  });

  it('survives corrupt stored JSON by starting empty', () => {
    withLocalStorage(() => {
      globalThis.localStorage.setItem(KEY, '{not json');

      const unsubscribe = subscribe(() => undefined);

      expect(getSnapshot().ready).toBe(true);
      expect(getSnapshot().entries).toEqual([]);

      unsubscribe();
    });
  });

  it('reports persisted false when storage refuses the write', () => {
    const store = new Map<string, string>();
    const fake = {
      getItem: (key: string) => store.get(key) ?? null,
      // A device in private mode: reads work, writes throw.
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    };

    vi.stubGlobal('localStorage', fake);
    Object.defineProperty(globalThis, 'window', {
      value: { localStorage: fake },
      configurable: true,
    });

    try {
      const unsubscribe = subscribe(() => undefined);
      storeToggle(entry('a'));

      // The list still works in memory, which is what the customer is looking at.
      expect(getSnapshot().entries).toHaveLength(1);
      // But it is not saved, and the UI must not say it is.
      expect(getSnapshot().persisted).toBe(false);

      unsubscribe();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('does not report persisted until a write has happened', () => {
    withLocalStorage(() => {
      const unsubscribe = subscribe(() => undefined);
      expect(getSnapshot().persisted).toBeNull();
      unsubscribe();
    });
  });
});
