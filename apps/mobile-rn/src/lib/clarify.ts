/**
 * Clarification loop — the RN counterpart of `apps/web/src/lib/clarify.ts`.
 *
 * Byte-for-byte the same logic as the web client, and deliberately so: the loop
 * is a safety-sensitive path (an emergency on round one must still be caught on
 * round two), and two clients can only both be right about it if neither one
 * decides. The pure functions below are ported, not rewritten.
 *
 * `POST /v1/intake` returns `clarifying_questions` — up to three, with a type
 * and possibly a set of options. The old clients rendered them as a read-only
 * list; this closes the loop by folding the answers into the *next* request's
 * text and re-calling the same endpoint, so the server sees a fuller description
 * of the same problem, re-runs the same safety pipeline over it, and re-ranks.
 */

/** The server's own ceiling (FSD 7.5, clarification loop ≤ 3 questions). */
export const MAX_CLARIFY_QUESTIONS = 3;

/** Client-side belt and braces, in case the server's cap ever moves. */
export const MAX_CLARIFY_ROUNDS = 3;

/** `POST /v1/intake` refuses anything longer; the client must not send it. */
export const MAX_INTAKE_CHARS = 10_000;

/** How much of the payload is reserved for the customer's original words. */
const ORIGINAL_TEXT_RESERVE = 4_000;

/** Per-answer ceiling. Three questions times this is the whole clarification budget. */
export const MAX_ANSWER_CHARS = 400;

export type ClarifyingQuestion = {
  /** The question text. Also the key an answer is filed under. */
  q: string;
  /** `open_ended`, `single_choice`, … . Presentation only; never branch on it. */
  type: string;
  options: readonly string[];
};

export type ClarifyDraft = {
  questions: readonly ClarifyingQuestion[];
  /** Question text to answer. Keyed by the question, so reordering is harmless. */
  answers: Readonly<Record<string, string>>;
};

export const EMPTY_DRAFT: ClarifyDraft = { questions: [], answers: {} };

/**
 * Reads `clarifying_questions` out of a decoded response.
 *
 * Tolerant by construction: an option that is not a string, a question with no
 * text, or a payload where the field is the wrong type all degrade to "no
 * questions" rather than throwing. A malformed question must not take down a
 * result the customer is reading, and a question with no text cannot be keyed,
 * so it is dropped rather than rendered unanswerable.
 */
export function parseClarifyingQuestions(value: unknown): ClarifyingQuestion[] {
  if (!Array.isArray(value)) return [];

  return value.flatMap((entry) => {
    if (typeof entry !== 'object' || entry === null) return [];
    const row = entry as Record<string, unknown>;

    const q = typeof row['q'] === 'string' ? row['q'].trim() : '';
    if (q.length === 0) return [];

    const options = Array.isArray(row['options'])
      ? row['options'].flatMap((option) =>
          typeof option === 'string' && option.trim().length > 0 ? [option.trim()] : [],
        )
      : [];

    const type = typeof row['type'] === 'string' && row['type'].length > 0 ? row['type'] : 'open_ended';

    return [{ q, type, options }];
  });
}

/**
 * A draft from a response's questions, capped at the server's own limit.
 */
export function draftFromQuestions(value: unknown): ClarifyDraft {
  return { questions: parseClarifyingQuestions(value).slice(0, MAX_CLARIFY_QUESTIONS), answers: {} };
}

export function nextUnanswered(draft: ClarifyDraft): ClarifyingQuestion | null {
  return draft.questions.find((question) => (draft.answers[question.q] ?? '').trim().length === 0) ?? null;
}

export function unansweredCount(draft: ClarifyDraft): number {
  return draft.questions.filter((question) => (draft.answers[question.q] ?? '').trim().length === 0)
    .length;
}

export function isClarifyComplete(draft: ClarifyDraft): boolean {
  return draft.questions.length > 0 && unansweredCount(draft) === 0;
}

/**
 * Records an answer.
 *
 * A blank answer is refused rather than stored. An empty string in `answers` would
 * make `isClarifyComplete` true, which would let the customer skip a question the
 * server asked by pressing the button without typing.
 */
export function answerQuestion(draft: ClarifyDraft, question: string, answer: string): ClarifyDraft {
  const key = question.trim();
  const value = answer.trim().slice(0, MAX_ANSWER_CHARS);
  if (key.length === 0 || value.length === 0) return draft;

  return { questions: draft.questions, answers: { ...draft.answers, [key]: value } };
}

/**
 * Removes an answer.
 *
 * Separate from `answerQuestion` on purpose: an emptied box means the customer
 * wants to start over, and the completion invariant is held by never *storing* an
 * empty answer rather than by making the box un-emptyable.
 */
export function clearAnswer(draft: ClarifyDraft, question: string): ClarifyDraft {
  const key = question.trim();
  if (key.length === 0 || !(key in draft.answers)) return draft;

  const answers = { ...draft.answers };
  delete answers[key];
  return { questions: draft.questions, answers };
}

export function answeredPairs(draft: ClarifyDraft): { q: string; a: string }[] {
  return draft.questions
    .map((question) => ({ q: question.q, a: draft.answers[question.q] ?? '' }))
    .filter((pair) => pair.a.trim().length > 0);
}

/** Cuts at a word boundary, so a truncated answer does not end mid-word. */
function truncate(value: string, limit: number): string {
  if (value.length <= limit) return value;
  const cut = value.slice(0, limit);
  const boundary = cut.lastIndexOf(' ');
  return (boundary > limit * 0.6 ? cut.slice(0, boundary) : cut).trimEnd();
}

/**
 * The text for the next intake call: the original request, then the answers.
 */
export function clarifyContext(originalText: string, draft: ClarifyDraft): string {
  const original = originalText.trim();
  const pairs = answeredPairs(draft);
  if (pairs.length === 0) return original.slice(0, MAX_INTAKE_CHARS);

  const header = '\n\nTo answer the questions above:\n';
  const body = pairs.map((pair) => `- ${pair.q}\n  ${truncate(pair.a, MAX_ANSWER_CHARS)}`).join('\n');

  const originalBudget = Math.min(original.length, ORIGINAL_TEXT_RESERVE);
  const kept = truncate(original, originalBudget);
  const merged = `${kept}${header}${body}`;

  return merged.length <= MAX_INTAKE_CHARS
    ? merged
    : truncate(merged, MAX_INTAKE_CHARS);
}

/**
 * Whether a clarification is worth sending.
 *
 * A round is only worth a network call if the customer actually answered
 * something. Without this, "continue" on a fresh draft would re-send the original
 * request verbatim — burning a matching call, a model call and a slot in the rate
 * limit to produce the same answer the customer is already looking at.
 */
export function shouldResubmit(draft: ClarifyDraft): boolean {
  return answeredPairs(draft).length > 0;
}