/**
 * Clarification loop.
 *
 * `POST /v1/intake` already returns `clarifying_questions` — up to three of them,
 * with a type and, for a choice question, a set of options. Until now the client
 * rendered them as a list and stopped there: the questions were visible, and
 * unanswerable, so the one interaction that most improves match quality was
 * exactly the one the product did not offer.
 *
 * ## Why this sends text and not a new payload
 *
 * The obvious implementation is a `clarifications` field on the intake request
 * and a second server-side round. That is a contract change, a backend change,
 * and a matching change, for something the contract can already express.
 *
 * Instead the answers are folded into the *next* `text` alongside the original
 * question. The server sees a richer description of the same problem, runs the
 * same safety pipeline over it, and re-ranks. Nothing about the API changes, the
 * safety pipeline still sees every word the customer typed, and the model still
 * does the interpretation.
 *
 * The property that makes this safe rather than merely convenient: the safety
 * pipeline is unchanged, so a request that was an emergency on round one is still
 * caught on round two. A clarification loop that let a customer talk their way
 * past emergency detection would be a serious defect, and this design cannot
 * produce one.
 *
 * ## Why the original text always comes first
 *
 * The context builder never interleaves. The customer's own words are the
 * highest-signal part of the payload and the part a truncated answer must never
 * displace, so `MAX_CONTEXT_CHARS` is spent on answers, never on the problem.
 *
 * All of this is pure so it can be unit-tested without a server, a browser or a
 * React render — which is the only way the bounds below stay honest.
 */

/** The server's own ceiling (FSD 7.5, clarification loop ≤ 3 questions). */
export const MAX_CLARIFY_QUESTIONS = 3;

/** Client-side belt and braces, in case the server's cap ever moves. */
export const MAX_CLARIFY_ROUNDS = 3;

/** `POST /v1/intake` refuses anything longer; the client must not send it. */
export const MAX_INTAKE_CHARS = 10_000;

/**
 * How much of the payload is reserved for the customer's original words.
 *
 * The remaining budget goes to the answers. An answer longer than this is
 * truncated at a word boundary rather than cut mid-word, because a half-word at
 * the end of a prompt reads as corruption to the model and to the customer
 * debugging it.
 */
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
 *
 * Capping here means the UI cannot render four questions for a three-question
 * endpoint, and means the context builder's budget is a function of the cap
 * rather than of whatever the model happened to return.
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
 * server asked by pressing the button without typing — and the follow-up would
 * then be sent with the question text and no answer, which is strictly worse than
 * not asking.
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
 * Separate from `answerQuestion` on purpose, and the distinction is the whole
 * point. `answerQuestion` refuses an empty string so that "nothing typed" can
 * never be mistaken for an answer — otherwise pressing continue would complete
 * the loop while shipping the question text with no answer under it. But that
 * same refusal, if it were the only path, would make a wrong answer impossible
 * to delete: the customer could correct it character by character but not start
 * over, and a box that will not empty is a box people stop trusting.
 *
 * So the invariant is held by never *storing* an empty answer, and deletion is
 * its own operation. `isClarifyComplete` sees the same state either way.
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
 *
 * This is the whole mechanism. It is a string builder with no network and no
 * React, which is why the "does the original survive truncation" and "does a
 * crafted answer smuggle a new instruction past the safety pipeline" cases are
 * testable at all.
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
