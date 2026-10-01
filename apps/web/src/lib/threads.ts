/**
 * Continuity — the case thread.
 *
 * ## The business problem
 *
 * `DELIVERY_PLAN.md` §6 sets the north star as the 30-day repeat rate, and the MVP
 * gate as repeat usage rather than downloads. But the product as built has no
 * memory at all: a customer describes a problem, gets a ranked list, and the next
 * visit starts from nothing. "My AC still isn't cooling" is a sentence with no
 * referent, because the previous conversation is gone.
 *
 * That is not a missing feature, it is the reason the north-star metric will
 * underperform. A marketplace that forgets you makes the customer re-brief the
 * platform every time, and re-briefing is exactly the effort that stops people
 * coming back.
 *
 * So a request becomes a *thread*: a titled, ordered record of what was asked,
 * what was answered and who was matched. Resuming a thread re-sends the
 * accumulated context through the same intake endpoint, so the AI knows the
 * history and the ranking reflects the whole case rather than the last sentence.
 *
 * ## What it is not
 *
 * It is not a chat history, and it does not store anything about the *conversation*
 * with an expert — that is Stage 6 and it belongs on the server. A thread holds
 * what the customer typed and what the platform classified. Nothing here is a
 * transcript, nothing here is evidence, and nothing here may be used to decide a
 * dispute.
 *
 * Privacy follows from that: a thread is derived from data the customer already
 * gave us, held on their own device, and clearing it is one action. The
 * `COMPLIANCE_MATRIX.md` retention rules apply to the server copy, which does not
 * exist yet.
 */

export const THREADS_LIMIT = 20;

/** Title length. Long enough to be recognisable, short enough for a list row. */
export const THREAD_TITLE_CHARS = 60;

/** Per-turn ceiling, mirroring the intake endpoint's own bound. */
export const MAX_TURN_CHARS = 2_000;

export type ThreadTurnKind = 'ask' | 'clarify' | 'match';

export type ThreadTurn = {
  /** ISO 8601, for ordering and display. Never used to compute a billable duration. */
  at: string;
  kind: ThreadTurnKind;
  /** What the customer typed this turn, or the classifier's one-line read. */
  text: string;
  /** Experts the server returned this turn, in its order. */
  expertIds: readonly string[];
};

export type ThreadStatus = 'open' | 'matched' | 'closed';

export type Thread = {
  id: string;
  title: string;
  /** The first request, verbatim. The thread's anchor; never truncated away. */
  originalText: string;
  createdAt: string;
  updatedAt: string;
  categoryKey: string | null;
  turns: readonly ThreadTurn[];
  status: ThreadStatus;
};

/**
 * A title from the customer's own words.
 *
 * Cut on a word boundary, because a title ending mid-word ("my airconditioning u")
 * is worse than no title. Falls back to a generic label for text that is
 * whitespace, which is a case the server would normally have rejected upstream —
 * handled here anyway, because a thread with an untitled row is unreadable.
 */
export function threadTitle(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length === 0) return 'Untitled request';

  if (flat.length <= THREAD_TITLE_CHARS) return flat;

  const cut = flat.slice(0, THREAD_TITLE_CHARS);
  const boundary = cut.lastIndexOf(' ');
  return `${(boundary > THREAD_TITLE_CHARS * 0.5 ? cut.slice(0, boundary) : cut).trimEnd()}…`;
}

/**
 * A short, stable, content-derived id.
 *
 * No `crypto.randomUUID`, so this stays pure and testable, and so resuming a
 * thread twice from the same first request lands on the same thread instead of
 * forking a second one. Two customers who send the identical first request get the
 * same id — which is fine, because a thread is per-device and never compared
 * across devices.
 */
export function threadId(originalText: string): string {
  const source = originalText.replace(/\s+/g, ' ').trim().toLowerCase();
  let hash = 0x811c9dc5;
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `th_${hash.toString(36)}`;
}

export function startThread(text: string, at: string): Thread | null {
  const original = text.trim();
  if (original.length === 0) return null;

  return {
    id: threadId(original),
    title: threadTitle(original),
    originalText: original,
    createdAt: at,
    updatedAt: at,
    categoryKey: null,
    turns: [
      {
        at,
        kind: 'ask',
        text: original.slice(0, MAX_TURN_CHARS),
        expertIds: [],
      },
    ],
    status: 'open',
  };
}

/**
 * Appends a turn and advances the status.
 *
 * `matched` is set when the server returned experts, which is the honest signal
 * that this thread has a next step — and it is what makes the list scannable
 * without opening anything. A thread that got a match and a thread that did not
 * look identical otherwise, and they are not the same situation for the customer.
 */
export function appendTurn(
  thread: Thread,
  turn: { kind: ThreadTurnKind; text: string; expertIds?: readonly string[]; at: string },
): Thread {
  const expertIds = turn.expertIds ?? [];
  const appended: ThreadTurn = {
    at: turn.at,
    kind: turn.kind,
    text: turn.text.trim().slice(0, MAX_TURN_CHARS),
    expertIds: [...expertIds],
  };

  const status: ThreadStatus =
    appended.kind === 'match' ? 'matched' : thread.status === 'matched' ? 'matched' : 'open';

  return {
    ...thread,
    turns: [...thread.turns, appended],
    updatedAt: turn.at,
    status,
  };
}

/** Files a classification against a thread without adding a turn of its own. */
export function withCategory(thread: Thread, categoryKey: string | null): Thread {
  return thread.categoryKey === categoryKey ? thread : { ...thread, categoryKey };
}

/**
 * The text to resend when a thread is resumed.
 *
 * This is the feature. The customer does not retype anything: the original
 * request and the follow-ups go back through `POST /v1/intake` as one description,
 * so the classifier sees the case and the ranking reflects it.
 *
 * Newest turns are appended and older ones dropped when the budget is exceeded —
 * the opposite trade-off from the clarification builder, and deliberately so. In a
 * clarification the first sentence *is* the problem. In a resumed thread the most
 * recent turns are what changed ("it stopped again after the filter was
 * replaced"), and the original is still valuable but is the thing to sacrifice
 * first.
 */
export function threadResumeText(thread: Thread, maxChars = 6_000): string {
  // Everything after the opening turn, whatever its kind.
  //
  // Not `kind !== 'ask'`. A customer continuing a case types another ask, and
  // filtering by kind silently dropped exactly the turns this function exists to
  // send — the AI would have resumed with the original problem and none of the
  // history. The opening turn is identified by position, because `startThread`
  // puts it first and `originalText` already carries it verbatim.
  const followUps = thread.turns.slice(1);
  if (followUps.length === 0) return thread.originalText;

  const lines: string[] = [];
  for (let index = followUps.length - 1; index >= 0; index -= 1) {
    const turn = followUps[index];
    if (turn === undefined) continue;
    lines.push(turn.text.slice(0, MAX_TURN_CHARS));
  }

  // Newest first while trimming, then reversed, so what survives is the most
  // recent context rather than the oldest.
  const budget = Math.max(0, maxChars - thread.originalText.length - 32);
  const kept: string[] = [];
  let spent = 0;
  for (const line of lines) {
    if (spent + line.length > budget) break;
    kept.push(line);
    spent += line.length;
  }

  const follow = kept.reverse().join('\n');
  return follow.length === 0
    ? thread.originalText
    : `${thread.originalText}\n\nFollow-ups:\n${follow}`;
}

export function turnCount(thread: Thread): number {
  return thread.turns.length;
}

/** The most recent turn's experts, for a "continue with…" label. */
export function latestExperts(thread: Thread): readonly string[] {
  for (let index = thread.turns.length - 1; index >= 0; index -= 1) {
    const turn = thread.turns[index];
    if (turn !== undefined && turn.expertIds.length > 0) return turn.expertIds;
  }
  return [];
}

/** Most recently updated first — the order a returning customer expects. */
export function sortThreads(threads: readonly Thread[]): Thread[] {
  return [...threads].sort((a, b) => {
    if (a.updatedAt !== b.updatedAt) return a.updatedAt < b.updatedAt ? 1 : -1;
    return a.id.localeCompare(b.id);
  });
}

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const asString = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;

const TURN_KINDS: readonly ThreadTurnKind[] = ['ask', 'clarify', 'match'];

function toTurn(value: unknown): ThreadTurn | null {
  const row = asRecord(value);
  const text = asString(row['text']).trim();
  if (text.length === 0) return null;

  const kind = TURN_KINDS.find((candidate) => candidate === row['kind']);
  return {
    at: asString(row['at']),
    kind: kind ?? 'ask',
    text,
    expertIds: Array.isArray(row['expertIds'])
      ? row['expertIds'].filter((entry): entry is string => typeof entry === 'string')
      : [],
  };
}

function toThread(value: unknown): Thread | null {
  const row = asRecord(value);
  const originalText = asString(row['originalText']).trim();
  // A thread with no original text cannot be resumed — the resume text *is* the
  // original — so it is dropped rather than rendered as a row that does nothing.
  if (originalText.length === 0) return null;

  const turns = Array.isArray(row['turns'])
    ? row['turns'].flatMap((entry) => {
        const turn = toTurn(entry);
        return turn === null ? [] : [turn];
      })
    : [];

  const createdAt = asString(row['createdAt']);

  return {
    id: asString(row['id'], threadId(originalText)),
    title: asString(row['title'], threadTitle(originalText)),
    originalText,
    createdAt,
    updatedAt: asString(row['updatedAt'], createdAt),
    categoryKey: typeof row['categoryKey'] === 'string' ? row['categoryKey'] : null,
    turns: turns.length > 0 ? turns : [{ at: createdAt, kind: 'ask', text: originalText, expertIds: [] }],
    status: row['status'] === 'matched' || row['status'] === 'closed' ? row['status'] : 'open',
  };
}

export function readThreads(raw: string | null | undefined): Thread[] {
  if (typeof raw !== 'string' || raw.length === 0) return [];
  if (raw.length > 128_000) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  const seen = new Set<string>();
  return sortThreads(
    parsed.flatMap((value) => {
      const thread = toThread(value);
      if (thread === null || seen.has(thread.id)) return [];
      seen.add(thread.id);
      return [thread];
    }).slice(0, THREADS_LIMIT),
  );
}

export function serialiseThreads(threads: readonly Thread[]): string {
  return JSON.stringify(sortThreads(threads).slice(0, THREADS_LIMIT));
}
