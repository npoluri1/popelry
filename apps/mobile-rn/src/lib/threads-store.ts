/**
 * The continuity thread list as an external store (RN, memory-backed).
 *
 * Same shape and reasoning as `apps/web/src/lib/threads-store.ts`, with the
 * persistence seam described in `shortlist-store.ts`: memory today, AsyncStorage
 * later, same pure logic either way. The mutators are named the same as the web
 * store's so the component flow ports verbatim.
 *
 * A thread is not one customer action but a sequence of them — ask, clarify,
 * match, then a follow-up on the next visit — and the id is derived from the
 * *original* text, so a follow-up updates the thread it belongs to instead of
 * forking a new one.
 */

import {
  appendTurn,
  latestExperts,
  serialiseThreads,
  sortThreads,
  startThread,
  threadResumeText,
  threadTitle,
  withCategory,
  type Thread,
  type ThreadTurnKind,
} from './threads';

export type ThreadsSnapshot = {
  threads: readonly Thread[];
  ready: boolean;
  persisted: boolean | null;
};

const EMPTY: ThreadsSnapshot = { threads: [], ready: true, persisted: null };

let snapshot: ThreadsSnapshot = EMPTY;
const listeners = new Set<() => void>();

function commit(threads: readonly Thread[]): void {
  snapshot = {
    ...snapshot,
    threads: sortThreads(threads),
    persisted: persist(serialiseThreads(threads)),
  };
  for (const listener of listeners) listener();
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getSnapshot(): ThreadsSnapshot {
  return snapshot;
}

/** RN never server-renders, so there is no separate snapshot to hand out. */
export function getServerSnapshot(): ThreadsSnapshot {
  return EMPTY;
}

/** Finds a thread by id, or null. */
export function findThread(id: string): Thread | null {
  return snapshot.threads.find((thread) => thread.id === id) ?? null;
}

export type StartInput = {
  text: string;
  at: string;
  /** The classifier's category, if the response carried one. */
  categoryKey?: string | null;
};

/**
 * Files the opening request.
 *
 * `startThread` derives the id from the request text, so submitting the same first
 * sentence twice returns the thread that already exists rather than a duplicate —
 * which is the behaviour a customer gets when they double-tap a slow submit button,
 * and the behaviour they want.
 */
export function storeStart(input: StartInput): Thread | null {
  const existing = startThread(input.text, input.at);
  if (existing === null) return null;

  const found = snapshot.threads.find((thread) => thread.id === existing.id);
  if (found !== undefined) return found;

  const thread = withCategory(existing, input.categoryKey ?? null);
  commit([...snapshot.threads, thread]);
  return thread;
}

/**
 * Appends a turn to a thread, creating it if this is the first thing seen for that
 * request.
 *
 * One function rather than two, because the caller does not know which situation it
 * is in: a fresh submission is a start, a resubmission and a resumed follow-up are
 * both appends, and branching on that in the component would be a place to get it
 * wrong.
 */
export function storeAppend(input: {
  id: string | null;
  originalText: string;
  turn: { kind: ThreadTurnKind; text: string; expertIds?: readonly string[]; at: string };
  categoryKey?: string | null;
}): Thread | null {
  const anchor = input.originalText.trim();
  if (anchor.length === 0) return null;

  const id = input.id ?? startThread(anchor, input.turn.at)?.id ?? null;
  if (id === null) return null;

  const found = snapshot.threads.find((thread) => thread.id === id);
  const base =
    found ??
    // First turn of a new thread. The opening ask is added by `startThread`, so a
    // thread created here already has one turn and this append lands on top of it
    // rather than replacing it.
    withCategory(startThread(anchor, input.turn.at)!, input.categoryKey ?? null);

  const thread = appendTurn(base, input.turn);
  commit(found === undefined ? [...snapshot.threads, thread] : replace(snapshot.threads, thread));
  return thread;
}

function replace(threads: readonly Thread[], thread: Thread): Thread[] {
  return threads.map((candidate) => (candidate.id === thread.id ? thread : candidate));
}

/**
 * The text to resend for a thread.
 *
 * Exposed from the store rather than recomputed in the component so the resume
 * payload is built from the same copy of the thread the list is rendering.
 */
export function storeResumeText(id: string): string | null {
  const thread = findThread(id);
  return thread === null ? null : threadResumeText(thread);
}

export function storeClear(): void {
  commit([]);
}

export function storeClearOne(id: string): void {
  commit(snapshot.threads.filter((thread) => thread.id !== id));
}

export function selectLatestExperts(thread: Thread): readonly string[] {
  return latestExperts(thread);
}

/** Test seam: drops the store back to its initial state. */
export function __resetThreadsStore(): void {
  snapshot = EMPTY;
  listeners.clear();
}

/** Same seam contract as the other stores: memory today, AsyncStorage later. */
function persist(serialised: string): boolean {
  return persistThreads(serialised);
}

export const persistThreads = (_serialised: string): boolean => true;

export { threadTitle };
export type { Thread, ThreadTurnKind };