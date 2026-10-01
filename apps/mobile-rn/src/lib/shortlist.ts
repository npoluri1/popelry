/**
 * Expert shortlist — the RN counterpart of `apps/web/src/lib/shortlist.ts`.
 *
 * The web module's header explains the product reasoning; only the storage rule
 * differs here. The web client persists to `localStorage`; React Native has no
 * `localStorage`, so the same pure functions run over an in-memory store that is
 * reset when the app process dies. That is the documented split in the web
 * module — "`localStorage` on the web, memory in React Native, and the same pure
 * functions over the top — which is the point. The two clients cannot disagree
 * about what a shortlist is, because neither one decides."
 *
 * The functions are byte-for-byte the web logic. Do not diverge them.
 */

/** Three. See `apps/web/src/lib/shortlist.ts`; the limit is a product decision. */
export const SHORTLIST_LIMIT = 3;

export type ShortlistEntry = {
  /** Opaque expert id. The only field that must be present. */
  id: string;
  name: string;
  headline: string;
  /** Rating 0–5, or null when the server sent none. */
  rating: number | null;
  /** Per-minute price in minor units, or null when unknown. */
  pricePerMinuteMinor: number | null;
  currency: string | null;
  /** ISO 8601. Presentation only — the client never computes a duration from it. */
  availableNow: boolean;
  /** Order the server ranked them in, preserved so the table is not re-sorted. */
  rank: number;
  /** Why the ranking engine chose them, carried through so the reasons survive. */
  reasons: readonly string[];
};

/** `readShortlist` refuses anything longer, so a hand-edited key cannot be unbounded. */
const MAX_SERIALISED_CHARS = 32_000;

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const asString = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;

const asNullableString = (value: unknown): string | null =>
  typeof value === 'string' ? value : null;

const asNullableNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

const asStringArray = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];

function toEntry(value: unknown): ShortlistEntry | null {
  const row = asRecord(value);
  // An entry with no id cannot be removed, de-duplicated or booked, so it is
  // dropped. Every other field degrades to a blank rather than failing the load.
  const id = asString(row['id']).trim();
  if (id.length === 0) return null;

  return {
    id,
    name: asString(row['name'], 'Expert'),
    headline: asString(row['headline']),
    rating: asNullableNumber(row['rating']),
    pricePerMinuteMinor: asNullableNumber(row['pricePerMinuteMinor']),
    currency: asNullableString(row['currency']),
    availableNow: row['availableNow'] === true,
    rank: typeof row['rank'] === 'number' && Number.isFinite(row['rank']) ? row['rank'] : 0,
    reasons: asStringArray(row['reasons']),
  };
}

/**
 * Adds an expert.
 *
 * Idempotent on id — adding twice keeps the first copy, so a double-tap on a slow
 * device does not produce a duplicate row and then a duplicate booking. The list
 * is capped: past the limit the add is refused and the caller is expected to say
 * so, rather than silently dropping the new entry and leaving the customer
 * wondering why their pick did not appear.
 */
export function addToShortlist(
  list: readonly ShortlistEntry[],
  entry: ShortlistEntry,
): ShortlistEntry[] {
  if (list.some((existing) => existing.id === entry.id)) return [...list];
  if (list.length >= SHORTLIST_LIMIT) return [...list];
  return [...list, entry];
}

/** A full list returns itself unchanged, so `toggle` needs no special case. */
export function removeFromShortlist(
  list: readonly ShortlistEntry[],
  id: string,
): ShortlistEntry[] {
  return list.filter((entry) => entry.id !== id);
}

export function isShortlisted(list: readonly ShortlistEntry[], id: string): boolean {
  return list.some((entry) => entry.id === id);
}

export function isShortlistFull(list: readonly ShortlistEntry[]): boolean {
  return list.length >= SHORTLIST_LIMIT;
}

/**
 * The add/remove control's whole behaviour.
 */
export function toggleShortlist(
  list: readonly ShortlistEntry[],
  entry: ShortlistEntry,
): { list: ShortlistEntry[]; added: boolean; rejected: boolean } {
  if (isShortlisted(list, entry.id)) {
    return { list: removeFromShortlist(list, entry.id), added: false, rejected: false };
  }
  if (isShortlistFull(list)) {
    return { list: [...list], added: false, rejected: true };
  }
  return { list: addToShortlist(list, entry), added: true, rejected: false };
}

/**
 * Reads a persisted shortlist.
 *
 * Defensive on every layer: a malformed value yields an empty shortlist, which is
 * a recoverable state.
 */
export function readShortlist(raw: string | null | undefined): ShortlistEntry[] {
  if (typeof raw !== 'string' || raw.length === 0) return [];
  if (raw.length > MAX_SERIALISED_CHARS) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }

  if (!Array.isArray(parsed)) return [];

  // De-duplicated and capped on read, so a stored value cannot exceed the limit
  // the UI enforces and then fail to render in the compare table.
  const seen = new Set<string>();
  return parsed.flatMap((value) => {
    const entry = toEntry(value);
    if (entry === null || seen.has(entry.id)) return [];
    seen.add(entry.id);
    return [entry];
  }).slice(0, SHORTLIST_LIMIT);
}

export function serialiseShortlist(list: readonly ShortlistEntry[]): string {
  return JSON.stringify(list.slice(0, SHORTLIST_LIMIT));
}

/**
 * Rows for the compare table, in the order the customer added them.
 */
export function compareRows(list: readonly ShortlistEntry[]): ShortlistEntry[] {
  return [...list];
}