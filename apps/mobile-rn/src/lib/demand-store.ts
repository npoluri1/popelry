/**
 * The demand queue as an external store (RN, memory-backed).
 *
 * Same shape and reasoning as `apps/web/src/lib/demand-store.ts`, with the
 * persistence difference spelled out in `shortlist-store.ts`. A capture survives
 * navigation because the store lives at module scope, not inside a component.
 */

import {
  aggregateDemand,
  buildDemandRequest,
  enqueueDemand,
  isStrongSignal,
  radarSize,
  serialiseDemandQueue,
  type DemandChannel,
  type DemandInput,
  type DemandRecord,
  type DemandRequest,
  type DemandSignal,
} from './demand';

export type DemandSnapshot = {
  queue: readonly DemandRecord[];
  ready: boolean;
  persisted: boolean | null;
};

const EMPTY: DemandSnapshot = { queue: [], ready: true, persisted: null };

let snapshot: DemandSnapshot = EMPTY;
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

export function getSnapshot(): DemandSnapshot {
  return snapshot;
}

/** RN never server-renders, so there is no separate snapshot to hand out. */
export function getServerSnapshot(): DemandSnapshot {
  return EMPTY;
}

/**
 * Records an unmatched request.
 *
 * Returns whether a capture was actually kept, so the caller can tell the customer
 * the truth: a request the classifier placed nowhere and that failed to build is
 * not the same as one that is now sitting in a queue.
 */
export function storeCapture(input: DemandInput): boolean {
  const request = buildDemandRequest(input);
  if (request === null) return false;

  const queue = enqueueDemand(snapshot.queue, request);
  if (queue.length === snapshot.queue.length) return false;

  snapshot = { ...snapshot, queue, persisted: persist(serialiseDemandQueue(queue)) };
  emit();
  return true;
}

export function storeClear(): void {
  snapshot = { ...snapshot, queue: [], persisted: persist(serialiseDemandQueue([])) };
  emit();
}

/** Test seam: drops the store back to its initial state. */
export function __resetDemandStore(): void {
  snapshot = EMPTY;
  listeners.clear();
}

/**
 * The radar, computed from the queue.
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

/** Same seam contract as the web store: memory today, AsyncStorage later. */
function persist(serialised: string): boolean {
  return persistDemand(serialised);
}

export const persistDemand = (_serialised: string): boolean => true;

export type { DemandChannel, DemandInput, DemandRequest, DemandRecord, DemandSignal };