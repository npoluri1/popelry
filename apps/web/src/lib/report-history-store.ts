import { readStored, writeStored, type StoreKey } from './web-store';

/**
 * The report panel's recent-readings list, as an external store.
 *
 * The first version held this in `useState` plus an effect that read
 * `localStorage` and called `setState` — the exact shape `react-hooks` rejects,
 * and for the reason `shortlist-store.ts` spells out: an effect read followed by
 * an effect write is two renders to show a list that was already in storage.
 * `useSyncExternalStore` reads on subscription instead, after hydration, so the
 * server HTML and the first client render agree.
 *
 * History stays on the device: reports here are generated, not purchased, and a
 * browsing trail on a server is state nobody asked for. The cap of five keeps
 * the list a recency list rather than an archive.
 */

export type ReportHistoryEntry = {
  kind: string;
  title: string;
  at: string;
};

const KEY: StoreKey = 'reports';

export const REPORT_HISTORY_LIMIT = 5;

export type ReportHistorySnapshot = {
  entries: readonly ReportHistoryEntry[];
  /** True once storage has been read, or false while the server HTML stands. */
  ready: boolean;
};

const EMPTY: ReportHistorySnapshot = { entries: [], ready: false };

let snapshot: ReportHistorySnapshot = EMPTY;
let hydrated = false;
const listeners = new Set<() => void>();

function parse(raw: string | null): readonly ReportHistoryEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (row): row is ReportHistoryEntry =>
        typeof row === 'object' &&
        row !== null &&
        typeof (row as ReportHistoryEntry).kind === 'string' &&
        typeof (row as ReportHistoryEntry).title === 'string' &&
        typeof (row as ReportHistoryEntry).at === 'string',
    );
  } catch {
    // Corrupt storage costs the history list, nothing else.
    return [];
  }
}

function emit(): void {
  snapshot = { ...snapshot };
  for (const listener of listeners) listener();
}

function hydrate(): void {
  if (hydrated) return;
  hydrated = true;
  snapshot = { entries: parse(readStored(KEY)), ready: true };
  for (const listener of listeners) listener();
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  hydrate();
  return () => {
    listeners.delete(listener);
  };
}

export function getSnapshot(): ReportHistorySnapshot {
  return snapshot;
}

export function getServerSnapshot(): ReportHistorySnapshot {
  return EMPTY;
}

/**
 * Prepends a generated report to the recency list and persists it.
 *
 * The list is read at call time, so two reports landing before React re-renders
 * still deduplicate against the current list rather than a stale one. A write
 * that fails (private mode, quota) is dropped silently — the entries this call
 * produced stay visible for the session.
 */
export function storeAdd(entry: ReportHistoryEntry): void {
  const entries = [
    entry,
    ...snapshot.entries.filter((row) => !(row.title === entry.title && row.at === entry.at)),
  ].slice(0, REPORT_HISTORY_LIMIT);
  writeStored(KEY, JSON.stringify(entries));
  snapshot = { ...snapshot, entries };
  emit();
}

/** Test seam: drops the store back to its pre-hydration state. */
export function __resetReportHistoryStore(): void {
  snapshot = EMPTY;
  hydrated = false;
  listeners.clear();
}
