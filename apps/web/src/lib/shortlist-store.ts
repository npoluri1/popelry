import {
  readShortlist,
  removeFromShortlist,
  serialiseShortlist,
  toggleShortlist,
  type ShortlistEntry,
} from './shortlist';
import { readStored, writeStored, type StoreKey } from './web-store';

/**
 * The shortlist as an external store.
 *
 * `lib/shortlist.ts` owns the rules as pure functions. This file owns the one piece
 * of state they need to be useful — a single copy of the list that every component
 * on the page agrees on — and nothing else.
 *
 * ## Why a store rather than a component's state
 *
 * The first version of this held the list in `useState` inside a hook and wrote it
 * back with an effect. That is the shape React tells you not to use, for a reason
 * that showed up immediately: the write happened *after* the read, both as
 * effects, which is two renders to show a list that was already in storage. It also
 * made `toggle` close over `entries`, so two taps landing before a re-render both
 * toggled against the same stale list.
 *
 * `useSyncExternalStore` is the shape the platform actually has: a store that
 * already exists outside React, several components subscribing to it, and a write
 * that notifies rather than schedules. Toggling is now idempotent by construction
 * because the action reads the current list at the moment it runs, not at the
 * moment the component last rendered.
 *
 * ## Hydration
 *
 * `getServerSnapshot` returns an empty, not-ready list. Storage is read when the
 * first subscriber attaches, which React does after hydration, so the first
 * client render matches the server's HTML exactly and the stored list appears on
 * the following render. Reading storage during render instead would produce a
 * hydration mismatch on precisely the page whose whole job is showing a table.
 */

const KEY: StoreKey = 'shortlist';

export type ShortlistSnapshot = {
  entries: readonly ShortlistEntry[];
  /** True once storage has been read, or false while the server HTML stands. */
  ready: boolean;
  /** Whether the last write reached storage; null until there has been one. */
  persisted: boolean | null;
  /** Set by the most recent toggle that was refused for lack of room. */
  rejected: boolean;
};

const EMPTY: ShortlistSnapshot = {
  entries: [],
  ready: false,
  persisted: null,
  rejected: false,
};

let snapshot: ShortlistSnapshot = EMPTY;
let hydrated = false;
const listeners = new Set<() => void>();

function emit(): void {
  // A new object every time, so `useSyncExternalStore` sees a changed identity and
  // re-reads. Mutating in place would leave consumers rendering stale rows.
  snapshot = { ...snapshot };
  for (const listener of listeners) listener();
}

function hydrate(): void {
  if (hydrated) return;
  hydrated = true;
  // The read can throw on corrupt JSON; `readShortlist` treats that as empty, so
  // a bad value costs the customer their list and nothing else.
  const entries = readShortlist(readStored(KEY));
  snapshot = { entries, ready: true, persisted: snapshot.persisted, rejected: false };
  for (const listener of listeners) listener();
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  hydrate();
  return () => {
    listeners.delete(listener);
  };
}

export function getSnapshot(): ShortlistSnapshot {
  return snapshot;
}

export function getServerSnapshot(): ShortlistSnapshot {
  return EMPTY;
}

/**
 * Adds or removes an expert, and reports whether there was room.
 *
 * The list is read at call time, so this is correct even if two of these run
 * before React re-renders. `rejected` is set only by a refused add — a successful
 * add or a removal clears it, so the notice cannot outlive the condition that
 * produced it.
 */
export function storeToggle(entry: ShortlistEntry): void {
  const outcome = toggleShortlist(snapshot.entries, entry);
  snapshot = {
    ...snapshot,
    entries: outcome.list,
    rejected: outcome.rejected,
    persisted: writeStored(KEY, serialiseShortlist(outcome.list)),
  };
  emit();
}

export function storeRemove(id: string): void {
  const list = removeFromShortlist(snapshot.entries, id);
  snapshot = {
    ...snapshot,
    entries: list,
    rejected: false,
    persisted: writeStored(KEY, serialiseShortlist(list)),
  };
  emit();
}

export function storeClear(): void {
  snapshot = { ...snapshot, entries: [], rejected: false, persisted: writeStored(KEY, serialiseShortlist([])) };
  emit();
}

export function storeClearRejection(): void {
  if (!snapshot.rejected) return;
  snapshot = { ...snapshot, rejected: false };
  emit();
}

/** Test seam: drops the store back to its pre-hydration state. */
export function __resetShortlistStore(): void {
  snapshot = EMPTY;
  hydrated = false;
  listeners.clear();
}
