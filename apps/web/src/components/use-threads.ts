'use client';

import { useCallback, useMemo, useSyncExternalStore } from 'react';

import type { ThreadTurnKind } from '@/lib/threads';
import {
  getServerSnapshot,
  getSnapshot,
  storeAppend,
  storeClear,
  storeClearOne,
  storeStart,
  storeResumeText,
  subscribe,
  type ThreadsSnapshot,
} from '@/lib/threads-store';
import type { Thread } from '@/lib/threads';

/**
 * Case threads, bound to React.
 *
 * `append` takes the original text as well as the id because the id is *derived*
 * from that text, and a component should not have to know that to record a turn.
 * Passing the anchor keeps the derivation in one place.
 */
export type ThreadsState = ThreadsSnapshot & {
  start: (input: { text: string; at: string; categoryKey?: string | null }) => Thread | null;
  append: (input: {
    id: string | null;
    originalText: string;
    turn: { kind: ThreadTurnKind; text: string; expertIds?: readonly string[]; at: string };
    categoryKey?: string | null;
  }) => Thread | null;
  resumeText: (id: string) => string | null;
  clear: () => void;
  remove: (id: string) => void;
  find: (id: string) => Thread | null;
};

export function useThreads(): ThreadsState {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  // `find` reads the live store rather than the snapshot so a callback fired in the
  // same tick as an append sees the appended value.
  const find = useCallback((id: string) => snapshot.threads.find((t) => t.id === id) ?? null, [snapshot]);
  const resumeText = useCallback((id: string) => storeResumeText(id), []);

  return useMemo(
    () => ({
      ...snapshot,
      start: storeStart,
      append: storeAppend,
      resumeText,
      clear: storeClear,
      remove: storeClearOne,
      find,
    }),
    [snapshot, resumeText, find],
  );
}
