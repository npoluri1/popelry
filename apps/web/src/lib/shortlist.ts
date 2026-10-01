/**
 * Expert shortlist.
 *
 * A marketplace's hardest moment is not finding an expert; it is choosing one
 * when five are plausible. The ranked list answers "who can help", which is
 * necessary and not sufficient, and a customer holding two tabs open comparing a
 * ₹1,400/min career coach against a ₹2,600/min one is a customer the product
 * currently gives no help to at all.
 *
 * So: keep up to three, and compare them on the same axes. Two is a preference;
 * three is a decision. Beyond three the table stops being readable on a phone and
 * becomes a wishlist, and a wishlist is not something anyone pays for.
 *
 * ## Why this is a local store
 *
 * There is no `shortlists` table, and adding one before a customer has asked for
 * it would be building for a hypothesis. A shortlist is a *session* artifact: it
 * exists between the ranked list and the booking, on one device, for one
 * customer, and it is worthless to anyone else. The moment it needs to survive a
 * sign-in it becomes a server table, and that is a Stage 15 decision with a
 * migration behind it, not a `localStorage` key pretending to be one.
 *
 * `localStorage` on the web, memory in React Native, and the same pure functions
 * over the top — which is the point. The two clients cannot disagree about what a
 * shortlist is, because neither one decides.
 */

/** Three. See the note above; the limit is a product decision, not a storage one. */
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
  // dropped. Every other field degrades to a blank rather than failing the load:
  // losing a name is a cosmetic bug, losing the whole shortlist is a data bug.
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
 *
 * One function rather than an if/else in three components, because the rule that
 * matters is the cap: it has to hold identically on the ranked card, the profile
 * page and the directory row, and a cap that is enforced in the component is a
 * cap that gets forgotten in the third component.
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
 * Defensive on every layer, because this is untrusted input: it is a browser key
 * a user can edit, and a shortlist that throws on a corrupt value takes the expert
 * directory down with it. A malformed value yields an empty shortlist, which is a
 * recoverable state.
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

  // De-duplicated and capped on read, so a hand-edited key cannot exceed the
  // limit the UI enforces and then fail to render in the compare table.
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
 *
 * Insertion order rather than rank order, deliberately. The table is a decision
 * aid, and re-sorting it between visits — because an expert's rating moved by
 * 0.01 — moves the row under the customer's finger. The server's rank is carried
 * on each entry and shown as a column instead.
 */
export function compareRows(list: readonly ShortlistEntry[]): ShortlistEntry[] {
  return [...list];
}
