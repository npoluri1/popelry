import {
  appendTurn,
  readThreads,
  serialiseThreads,
  startThread,
  threadResumeText,
  threadTitle,
  sortThreads,
  withCategory,
  type Thread,
  type ThreadTurnKind,
} from './threads';
import { readStored, writeStored, type StoreKey } from './web-store';

/**
 * Case threads as an external store.
 *
 * The rules are in `lib/threads.ts`; this holds the one copy the whole app shares
 * and persists it. The `useSyncExternalStore` reasoning is the same as in
 * `shortlist-store.ts` and is not repeated.
 *
 * What is different is the write path. A thread is not one customer action but a
 * sequence of them — ask, clarify, match, then a follow-up on the next visit — and
 * the id is derived from the *original* text, so a follow-up updates the thread it
 * belongs to instead of forking a new one. `upsert` is therefore the only mutator:
 * there is no "add", because a thread is either already here or is not.
 */
const KEY: StoreKey = 'threads';

export type ThreadsSnapshot = {
  threads: readonly Thread[];
  ready: boolean;
  persisted: boolean | null;
};

const EMPTY: ThreadsSnapshot = { threads: [], ready: false, persisted: null };

let snapshot: ThreadsSnapshot = EMPTY;
let hydrated = false;
const listeners = new Set<() => void>();

function commit(threads: readonly Thread[]): void {
  snapshot = {
    ...snapshot,
    threads: sortThreads(threads),
    persisted: writeStored(KEY, serialiseThreads(threads)),
  };
  for (const listener of listeners) listener();
}

function hydrate(): void {
  if (hydrated) return;
  hydrated = true;
  const threads = readThreads(readStored(KEY));
  snapshot = { threads, ready: true, persisted: snapshot.persisted };
  for (const listener of listeners) listener();
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  hydrate();
  return () => {
    listeners.delete(listener);
  };
}

export function getSnapshot(): ThreadsSnapshot {
  return snapshot;
}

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
 * wrong. A turn for a thread that does not exist is anchored on `text`, which is
 * what a "new request" turn always has.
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
 * payload is built from the same copy of the thread the list is rendering — a
 * component that rebuilt the payload from props could send a context the customer
 * cannot see on the page.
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

/** Test seam: drops the store back to its pre-hydration state. */
export function __resetThreadsStore(): void {
  snapshot = EMPTY;
  hydrated = false;
  listeners.clear();
}

export { threadTitle };
export type { Thread };
