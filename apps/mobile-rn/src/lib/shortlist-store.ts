/**
 * The shortlist as an external store (RN, memory-backed).
 *
 * Same shape and same reasoning as `apps/web/src/lib/shortlist-store.ts`; the one
 * difference is persistence. The web store reads and writes `localStorage`; React
 * Native has none by default, so this store holds the single in-memory copy the
 * app shares and documents that it resets when the app process dies. When
 * `@react-native-async-storage/async-storage` lands, `persist` and `hydrate` are
 * the two seams to fill — the pure logic in `lib/shortlist.ts` does not change.
 *
 * `useSyncExternalStore` is why the list is not `useState` plus an effect: toggling
 * reads the list at the moment it runs, not at the moment the component last
 * rendered, so two taps landing before a re-render cannot both toggle the same
 * stale copy. RN has no server render, so there is no `getServerSnapshot` — the
 * list is simply ready from the first render.
 */

import {
  removeFromShortlist,
  serialiseShortlist,
  toggleShortlist,
  type ShortlistEntry,
} from './shortlist';

export type ShortlistSnapshot = {
  entries: readonly ShortlistEntry[];
  /** True once storage has been read; always true here because it is memory. */
  ready: boolean;
  /** Whether the last write reached storage; null until there has been one. */
  persisted: boolean | null;
  /** Set by the most recent toggle that was refused for lack of room. */
  rejected: boolean;
};

const EMPTY: ShortlistSnapshot = {
  entries: [],
  ready: true,
  persisted: null,
  rejected: false,
};

let snapshot: ShortlistSnapshot = EMPTY;
const listeners = new Set<() => void>();

function emit(): void {
  snapshot = { ...snapshot };
  for (const listener of listeners) listener();
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getSnapshot(): ShortlistSnapshot {
  return snapshot;
}

/** RN never server-renders, so there is no separate snapshot to hand out. */
export function getServerSnapshot(): ShortlistSnapshot {
  return EMPTY;
}

/**
 * Adds or removes an expert, and reports whether there was room.
 */
export function storeToggle(entry: ShortlistEntry): void {
  const outcome = toggleShortlist(snapshot.entries, entry);
  snapshot = {
    ...snapshot,
    entries: outcome.list,
    rejected: outcome.rejected,
    persisted: persist(serialiseShortlist(outcome.list)),
  };
  emit();
}

export function storeRemove(id: string): void {
  const list = removeFromShortlist(snapshot.entries, id);
  snapshot = {
    ...snapshot,
    entries: list,
    rejected: false,
    persisted: persist(serialiseShortlist(list)),
  };
  emit();
}

export function storeClear(): void {
  snapshot = { ...snapshot, entries: [], rejected: false, persisted: persist(serialiseShortlist([])) };
  emit();
}

export function storeClearRejection(): void {
  if (!snapshot.rejected) return;
  snapshot = { ...snapshot, rejected: false };
  emit();
}

/**
 * The persistence seam. Memory today, AsyncStorage later — the caller's in-memory
 * value carries on either way, so a false return is a downgrade and not a failure.
 */
function persist(serialised: string): boolean {
  return persistShortlist(serialised);
}

/** Test seam: drops the store back to its initial state. */
export function __resetShortlistStore(): void {
  snapshot = EMPTY;
  listeners.clear();
}

/** Exporting for symmetry with the web store; RN keeps it in memory for now. */
export const persistShortlist = (_serialised: string): boolean => true;