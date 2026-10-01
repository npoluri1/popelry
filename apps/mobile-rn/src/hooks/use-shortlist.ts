import { useCallback, useMemo, useSyncExternalStore } from 'react';

import {
  getServerSnapshot,
  getSnapshot,
  storeClear,
  storeClearRejection,
  storeRemove,
  storeToggle,
  subscribe,
  type ShortlistSnapshot,
} from '../lib/shortlist-store';
import type { ShortlistEntry } from '../lib/shortlist';

/**
 * The shortlist, bound to React.
 *
 * All of the behaviour lives in `lib/shortlist-store.ts`; this is the subscription.
 * There is deliberately no `useEffect` and no `useState` here — see the store for
 * why an effect-based version was the wrong shape.
 */
export type ShortlistState = ShortlistSnapshot & {
  toggle: (entry: ShortlistEntry) => void;
  remove: (id: string) => void;
  /** Empties the list. */
  clear: () => void;
  /** Dismisses the "list is full" notice without touching the list. */
  clearRejection: () => void;
};

export function useShortlist(): ShortlistState {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const toggle = useCallback((entry: ShortlistEntry) => storeToggle(entry), []);
  const remove = useCallback((id: string) => storeRemove(id), []);
  const clear = useCallback(() => storeClear(), []);
  const clearRejection = useCallback(() => storeClearRejection(), []);

  return useMemo(
    () => ({ ...snapshot, toggle, remove, clear, clearRejection }),
    [snapshot, toggle, remove, clear, clearRejection],
  );
}