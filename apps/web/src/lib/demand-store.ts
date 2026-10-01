import {
  aggregateDemand,
  buildDemandRequest,
  enqueueDemand,
  isStrongSignal,
  radarSize,
  readDemandQueue,
  serialiseDemandQueue,
  type DemandChannel,
  type DemandInput,
  type DemandRecord,
  type DemandRequest,
  type DemandSignal,
} from './demand';
import { readStored, writeStored, type StoreKey } from './web-store';

/**
 * The demand queue as an external store.
 *
 * Same shape and same reasoning as `shortlist-store.ts`: the arithmetic lives in
 * `lib/demand.ts` as pure functions, this owns the one mutable copy the components
 * share, and `useSyncExternalStore` is the subscription. Why it is not `useState`
 * plus an effect is written up there — the short version is that an effect-based
 * version writes storage before it has finished reading it, and every consumer gets
 * a second render for a value that was already on the device.
 *
 * The consequence that matters for demand capture is that a capture survives a
 * route change. The capture happens on the home page when a match comes back empty,
 * and the radar that reads it lives at a different URL; a store mounted under the
 * locale layout is what makes that work, and a component-scoped `useState` would
 * have lost the capture at the navigation.
 */
const KEY: StoreKey = 'demand';

export type DemandSnapshot = {
  queue: readonly DemandRecord[];
  ready: boolean;
  persisted: boolean | null;
};

const EMPTY: DemandSnapshot = { queue: [], ready: false, persisted: null };

let snapshot: DemandSnapshot = EMPTY;
let hydrated = false;
const listeners = new Set<() => void>();

function emit(): void {
  snapshot = { ...snapshot };
  for (const listener of listeners) listener();
}

function hydrate(): void {
  if (hydrated) return;
  hydrated = true;
  const queue = readDemandQueue(readStored(KEY));
  snapshot = { queue, ready: true, persisted: snapshot.persisted };
  for (const listener of listeners) listener();
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  hydrate();
  return () => {
    listeners.delete(listener);
  };
}

export function getSnapshot(): DemandSnapshot {
  return snapshot;
}

export function getServerSnapshot(): DemandSnapshot {
  return EMPTY;
}

/**
 * Records an unmatched request.
 *
 * Returns whether a capture was actually kept, so the caller can tell the customer
 * the truth: a request the classifier placed nowhere and that failed to build is
 * not the same as one that is now sitting in a queue. Both are silent on the
 * product today — nobody is notified either way — but the empty state on the radar
 * is what makes the gap visible, and a false "saved" would paper over it.
 */
export function storeCapture(input: DemandInput): boolean {
  const request = buildDemandRequest(input);
  if (request === null) return false;

  const queue = enqueueDemand(snapshot.queue, request);
  // De-duplication returns a new array with identical contents, so "no change" is
  // a real signal here: the request is already on the radar and there is nothing to
  // write or announce.
  if (queue.length === snapshot.queue.length) return false;

  snapshot = { ...snapshot, queue, persisted: writeStored(KEY, serialiseDemandQueue(queue)) };
  emit();
  return true;
}

export function storeClear(): void {
  snapshot = { ...snapshot, queue: [], persisted: writeStored(KEY, serialiseDemandQueue([])) };
  emit();
}

/** Test seam: drops the store back to its pre-hydration state. */
export function __resetDemandStore(): void {
  snapshot = EMPTY;
  hydrated = false;
  listeners.clear();
}

/**
 * The radar, computed from the queue.
 *
 * A selector rather than a stored value, deliberately. Aggregation is cheap for
 * twenty records and the result must be a pure function of the queue, so
 * recomputing it cannot go stale the way a cached copy can. It is also why the
 * `aggregateDemand` tests can assert the ordering rules directly.
 */
export function selectRadar(): {
  signals: readonly DemandSignal[];
  people: number;
  strongest: DemandSignal | null;
} {
  const signals = aggregateDemand(snapshot.queue);
  return {
    signals,
    people: radarSize(snapshot.queue),
    strongest: signals.find((signal) => isStrongSignal(signal)) ?? null,
  };
}

export type { DemandChannel, DemandRequest, DemandRecord, DemandSignal };
