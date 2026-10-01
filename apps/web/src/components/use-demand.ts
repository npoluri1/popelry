'use client';

import { useCallback, useMemo, useSyncExternalStore } from 'react';

import {
  getServerSnapshot,
  getSnapshot,
  selectRadar,
  storeCapture,
  storeClear,
  subscribe,
  type DemandSnapshot,
} from '@/lib/demand-store';
import type { DemandInput } from '@/lib/demand';

/**
 * The demand queue, bound to React.
 *
 * Same shape as `use-shortlist.ts`: a subscription and nothing else. The one thing
 * worth noting is that `capture` returns a boolean rather than being fire-and-forget
 * — the caller needs to know whether the request actually made it into the queue
 * before it can say anything to the customer about it.
 */
export type DemandState = DemandSnapshot & {
  /** True when a new request was queued; false when refused or already captured. */
  capture: (input: DemandInput) => boolean;
  clear: () => void;
  radar: () => ReturnType<typeof selectRadar>;
};

export function useDemand(): DemandState {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const capture = useCallback((input: DemandInput) => storeCapture(input), []);
  const clear = useCallback(() => storeClear(), []);

  // Derived per render rather than stored, so it cannot disagree with the queue it
  // was computed from. Twenty records is not a cost worth memoising around.
  const radar = useCallback(() => selectRadar(), []);

  return useMemo(
    () => ({ ...snapshot, capture, clear, radar }),
    [snapshot, capture, clear, radar],
  );
}
