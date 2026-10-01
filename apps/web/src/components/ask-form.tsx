'use client';

import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';

import {
  clarifyContext,
  draftFromQuestions,
  shouldResubmit,
  type ClarifyDraft,
} from '@/lib/clarify';
import type { MarketCode } from '@/lib/market';
import type { Thread, ThreadTurnKind } from '@/lib/threads';
import { CaseList } from './case-list';
import { ClarifyPanel } from './clarify-panel';
import { useDemand } from './use-demand';
import { useThreads } from './use-threads';
import { FileIcon, MicIcon, PhotoIcon, ShieldCheckIcon, SparkleIcon, VideoIcon } from './icons';
import { RankedExpertCard, type RankedExpert } from './ranked-expert-card';

/**
 * The ask-first entry point.
 *
 * This is the one interactive island on the page, and a client component on
 * purpose: the response is per-request and must not be cached or pre-rendered.
 * Everything around it stays a server component so it can be statically rendered
 * for SEO.
 *
 * Four contract rules are visible here:
 *   - the AI badge renders from `disclosure`, never hard-coded, so if the service
 *     stops claiming `ai_assistant` the UI cannot go on claiming it for them;
 *   - the AI-versus-human indicator follows `recommended_action`, which is the
 *     server's decision after re-validation, not the model's suggestion;
 *   - `error.code` drives the message and `error.message` is never displayed;
 *   - the expert list renders whatever order the server sent. The browser does
 *     not sort, filter or re-score it — ranking is server-side precisely so that
 *     a client cannot be the thing that decides who gets a paid session.
 *
 * The response shape is the backend's `IntakeView` (see `API_SPEC.md`), not the
 * AI platform's. The model classifies; the backend is what has a catalogue, a
 * candidate pool and a session row, so the backend's answer is the one with an
 * expert list in it.
 */

type Escalation = {
  detected: boolean;
  country_code: string;
  contacts: { service: string; number: string }[];
  message: string;
  flow_halted: boolean;
};

type Observability = {
  model?: string;
  prompt_version?: string;
  latency_ms?: number;
  tokens_in?: number;
  tokens_out?: number;
  cost_minor?: number;
  revalidation_notes?: string[];
};

type Ranking = {
  experts: RankedExpert[];
  considered: number;
  no_supply: boolean;
  degraded: boolean;
  weights: Record<string, number>;
};

type IntakeResult = {
  session_id: string;
  intent: string;
  category_key: string | null;
  subcategory_key: string | null;
  location: string | null;
  language: string;
  urgency: string;
  skills_required: string[];
  recommended_action: string;
  clarifying_questions: { q: string; type: string; options: string[] }[];
  ai_summary: string | null;
  confidence: number;
  safety_flags: string[];
  disclosure: string;
  observability: Observability;
  matching: Ranking | null;
};

/** Actions that mean a human, not the AI, is the right next step. */
const HUMAN_HANDOFF_ACTIONS = new Set([
  'HUMAN_EXPERT',
  'LOCAL_SERVICE',
  'VIDEO_CONSULTATION',
  'SCHEDULED_BOOKING',
]);

/** Input modes. Text is the only one wired; the rest arrive with their stages. */
const MODES = [
  { key: 'text', Icon: SparkleIcon, ready: true },
  { key: 'voice', Icon: MicIcon, ready: false },
  { key: 'photo', Icon: PhotoIcon, ready: false },
  { key: 'video', Icon: VideoIcon, ready: false },
  { key: 'file', Icon: FileIcon, ready: false },
] as const;

export function AskForm({ market = 'IN' }: { market?: MarketCode }) {
  const t = useTranslations('ask');
  const tHome = useTranslations('home');
  const tSafety = useTranslations('safety');
  const tMatch = useTranslations('match');
  const tDemand = useTranslations('demand');
  const tCases = useTranslations('cases');

  const [text, setText] = useState('');
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<IntakeResult | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [escalation, setEscalation] = useState<Escalation | null>(null);
  const [draft, setDraft] = useState<ClarifyDraft>({ questions: [], answers: {} });
  const [demandCaptured, setDemandCaptured] = useState<boolean | null>(null);
  /**
   * How many times a case has been continued. Not shown anywhere — it exists to
   * re-key the cases panel so it opens after a resume, which is the only way to
   * reveal a list that was collapsed a moment ago without hijacking the customer's
   * ability to collapse it again.
   */
  const [resumed, setResumed] = useState(0);

  const { start, append, resumeText } = useThreads();
  const { capture: captureDemand } = useDemand();

  /**
   * The request as first typed, kept apart from the textarea's live value.
   *
   * The clarification loop resends the original problem *plus* the answers, so it
   * needs the original rather than whatever is in the box now — and the box holds
   * the original, because the customer never retypes it. A ref rather than state
   * because it is written once per request and read by a callback, and re-rendering
   * the form on every keystroke to keep a value that never changes would be
   * pointless work.
   */
  const originalRequest = useRef('');

  /**
   * The case this request belongs to, or null if it has not started one.
   *
   * A ref, not state: nothing renders differently based on it, and putting it in
   * state would re-render the whole form — including the customer's half-typed
   * textarea — every time a thread was filed.
   */
  const activeThreadId = useRef<string | null>(null);

  async function send(payload: string, turn: ThreadTurnKind): Promise<void> {
    setPending(true);
    setErrorCode(null);
    setEscalation(null);

    try {
      const response = await fetch('/api/ai/intake', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: payload,
          locale: document.documentElement.lang || 'en',
          country_code: market,
        }),
      });
      const body: unknown = await response.json();

      if (!response.ok) {
        setResult(null);
        setErrorCode(readErrorCode(body));
        // An emergency is the one error that carries instructions rather than a
        // diagnosis, so its escalation is lifted out of the envelope and shown.
        setEscalation(readEscalation(body));
        return;
      }

      const parsed = body as IntakeResult;
      setResult(parsed);
      // Round two replaces round one's questions: the answers have been folded into
      // the text and re-asked against, so keeping the old list on screen would
      // invite the same answer to be given twice.
      setDraft(draftFromQuestions(parsed.clarifying_questions));

      recordTurn(turn, payload, parsed);
    } catch {
      setErrorCode('AI_PLATFORM_UNAVAILABLE');
    } finally {
      setPending(false);
    }
  }

  /**
   * Files what just happened against the case thread, and captures the request if
   * nobody could answer it.
   *
   * Two separate records for two separate reasons. The thread is continuity — this
   * request joins the case the customer came back to. The demand capture is
   * recruitment signal — it only fires when the server returned no expert at all,
   * because that is the only case where the words are evidence the platform should
   * not throw away. Capturing a *matched* request would flood the radar with demand
   * the platform has already satisfied, which is the opposite of useful.
   */
  function recordTurn(turn: ThreadTurnKind, sent: string, parsed: IntakeResult): void {
    const now = new Date().toISOString();
    const expertIds = (parsed.matching?.experts ?? []).map((expert) => expert.expert_id);

    if (turn === 'ask' && activeThreadId.current === null) {
      const thread = start({ text: sent, at: now, categoryKey: parsed.category_key });
      if (thread !== null) {
        activeThreadId.current = thread.id;
        append({
          id: thread.id,
          originalText: thread.originalText,
          turn: { kind: 'match', text: parsed.ai_summary ?? sent, expertIds, at: now },
        });
      }
      return;
    }

    if (activeThreadId.current !== null) {
      append({
        id: activeThreadId.current,
        originalText: originalRequest.current,
        turn: { kind: turn, text: sent, expertIds, at: now },
      });
    }

    const unmatched =
      (parsed.matching?.experts.length ?? 0) === 0 && parsed.recommended_action !== 'AI_ANSWER';

    if (unmatched) {
      const captured = captureDemand({
        text: sent,
        categoryKey: parsed.category_key,
        skills: parsed.skills_required,
        city: parsed.location,
        countryCode: market,
        locale: document.documentElement.lang || 'en',
        channel: 'web',
        urgency: parsed.urgency,
        createdAt: now,
      });
      setDemandCaptured(captured);
    } else {
      setDemandCaptured(null);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (pending || text.trim().length === 0) return;

    originalRequest.current = text;
    // A brand-new request starts a new case, so any case the customer was
    // continuing is released first. Getting this wrong would file two unrelated
    // problems under one thread and make the resume text nonsense.
    activeThreadId.current = null;
    setDraft({ questions: [], answers: {} });
    await send(text, 'ask');
  }

  /**
   * Re-sends the original request with the answers appended.
   *
   * The same endpoint, the same safety pipeline, the same matching — so an
   * emergency that was caught on round one is still caught here, and the server
   * still owns the ranking. Nothing about this is a second, softer code path.
   */
  async function handleResubmit(): Promise<void> {
    if (pending || !shouldResubmit(draft)) return;
    const payload = clarifyContext(originalRequest.current, draft);
    await send(payload, 'clarify');
  }

  /**
   * Continues a case from the list.
   *
   * The thread is not typed into the box and re-sent as a new problem. The
   * accumulated text is what goes to the server, so the classifier sees the history
   * and the ranking reflects the whole case; the textarea is left holding the
   * original request so the customer can see what is being continued, and typed
   * over if they would rather start again.
   */
  async function resumeCase(thread: Thread): Promise<void> {
    if (pending) return;

    const payload = resumeText(thread.id);
    if (payload === null) return;

    activeThreadId.current = thread.id;
    originalRequest.current = thread.originalText;
    setText(thread.originalText);
    setDraft({ questions: [], answers: {} });
    setResumed((count) => count + 1);
    await send(payload, 'ask');
  }

  const emergency = escalation !== null && escalation.detected;
  const humanNext = result !== null && HUMAN_HANDOFF_ACTIONS.has(result.recommended_action);
  const experts = result?.matching?.experts ?? [];

  return (
    <div className="stack">
      <form onSubmit={handleSubmit} noValidate>
        <label className="ask__label" htmlFor="ask-input">
          {t('label')}
        </label>
        <textarea
          id="ask-input"
          className="ask__input"
          name="text"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={t('placeholder')}
          maxLength={10_000}
          rows={3}
          required
        />

        <div className="ask__modes">
          <span className="visually-hidden">{tHome('inputModes')}</span>
          {MODES.map(({ key, Icon, ready }) => (
            <span key={key} className={ready ? 'mode' : 'mode mode--soon'} aria-hidden="true">
              <Icon size={14} />
              {tHome(`modes.${key}`)}
              {!ready && <span className="mode__soon">{t('soon')}</span>}
            </span>
          ))}
        </div>

        <div className="ask__footer">
          <button
            className="btn btn--primary btn--lg"
            type="submit"
            disabled={pending || text.trim().length === 0}
          >
            <SparkleIcon size={16} />
            {pending ? t('submitting') : t('submit')}
          </button>
          <span className="ask__hint">{t('hint')}</span>
        </div>
      </form>

      {/* Continuity, attached to the form rather than to a separate page.
          Continuing a case is a *request*, and this component owns the one code path
          that sends one. A "your cases" page with its own resume button would mean a
          second intake path, and the two would drift — which is exactly how a safety
          check ends up applied to the first and skipped on the second. Collapsed by
          default, because a first-time visitor has no cases and should not be shown a
          list of nothing above the ask box. */}
      {/* Keyed on the resume counter rather than given `open` directly. A controlled
          `open` would mean the customer could not collapse the panel afterwards,
          because every click would be overwritten by the prop; re-keying the element
          remounts it in the open state exactly once per resume and then leaves it
          theirs. */}
      <details className="ask__cases" key={`cases-${resumed}`} open={resumed > 0}>
        <summary>{tCases('title')}</summary>
        <CaseList onResume={resumeCase} />
      </details>

      {emergency && (
        <section className="result result--emergency" role="alert" aria-live="assertive">
          <h2>{tSafety('emergencyTitle')}</h2>
          <p>{tSafety('emergencyMessage')}</p>
          {escalation.contacts.length > 0 && (
            <ul className="emergency-contacts">
              {escalation.contacts.map((contact) => (
                <li key={contact.service}>
                  {contact.service}: <strong>{contact.number}</strong>
                </li>
              ))}
            </ul>
          )}
          <p className="muted" style={{ fontSize: 'var(--text-xs)' }}>
            {tSafety('emergencyCode')}: <code>{errorCode}</code>
          </p>
        </section>
      )}

      {errorCode !== null && !emergency && (
        <section className="result result--error" role="alert" aria-live="polite">
          <h2>{t('errorTitle')}</h2>
          <p>
            {t('errorCode')}: <code>{errorCode}</code>
          </p>
          <p>{t('errorHint')}</p>
        </section>
      )}

      {result !== null && (
        <section className="result" aria-live="polite" aria-labelledby="result-heading">
          <div className="section__head" style={{ marginBottom: 'var(--space-3)' }}>
            <h2 id="result-heading" className="section__title" style={{ fontSize: 'var(--text-xl)' }}>
              {t('resultTitle')}
            </h2>
            {/* Rendered from the response, never asserted by this component. */}
            <span className="ai-badge">
              <SparkleIcon size={12} />
              {result.disclosure === 'ai_assistant' ? t('disclosure') : result.disclosure}
            </span>
          </div>

          {/* The handoff indicator. AI assists and routes; a qualified human
              gives professional advice (FSD 3.2). Showing which of the two the
              server chose is the point of the distinction, not decoration. */}
          <p className={humanNext ? 'human-badge' : 'ai-badge'}>
            {humanNext ? (
              <>
                <ShieldCheckIcon size={12} />
                {t('nextHuman')}
              </>
            ) : (
              <>
                <SparkleIcon size={12} />
                {t('nextAi')}
              </>
            )}
          </p>

          <dl className="result__grid">
            <Field label={t('intent')} value={result.intent} />
            <Field label={t('category')} value={result.category_key} />
            <Field label={t('subcategory')} value={result.subcategory_key} />
            <Field label={t('action')} value={result.recommended_action} />
            <Field label={t('urgency')} value={result.urgency} />
            <Field label={t('confidence')} value={`${Math.round(result.confidence * 100)}%`} />
            <Field
              label={t('skills')}
              value={result.skills_required.length > 0 ? result.skills_required.join(', ') : null}
            />
          </dl>

          {result.ai_summary !== null && result.ai_summary.length > 0 && (
            <p className="result__summary">{result.ai_summary}</p>
          )}

          {result.clarifying_questions.length > 0 && (
            <ClarifyPanel
              draft={draft}
              onDraftChange={setDraft}
              onResubmit={handleResubmit}
              pending={pending}
            />
          )}

          {result.safety_flags.length > 0 && (
            <p className="result__flags">
              {t('flags')}:{' '}
              {result.safety_flags.map((flag) => (
                <code key={flag}>{flag}</code>
              ))}
            </p>
          )}

          {/* The ranked list, and where the matching half of the answer lives. */}
          {result.matching !== null && (
            <div className="matches" style={{ marginTop: 'var(--space-5)' }}>
              <div className="section__head" style={{ marginBottom: 'var(--space-3)' }}>
                <h3 className="section__title" style={{ fontSize: 'var(--text-lg)' }}>
                  {tMatch('title')}
                </h3>
                <span className="muted" style={{ fontSize: 'var(--text-xs)' }}>
                  {tMatch('considered', { count: result.matching.considered })}
                </span>
              </div>

              {/* Degradation is stated, not hidden. A list that is not
                  personalised looks identical to one that is, and a customer
                  who is told why will read it differently. */}
              {result.matching.degraded && (
                <p className="result__flags">{tMatch('degraded')}</p>
              )}

              {experts.length === 0 ? (
                <div className="no-supply">
                  <p className="muted">{tMatch('empty')}</p>

                  {/* Said plainly, because an empty match is a fact about supply
                      and not a failure of the customer's request. It is also the
                      only place that makes clear nobody is being told about the gap
                      — there is no notification service, and a "we'll let you know"
                      would be a promise the platform cannot keep. */}
                  {demandCaptured === true && (
                    <p className="storage-note">{tDemand('captured')}</p>
                  )}
                  {demandCaptured === false && (
                    <p className="muted" style={{ fontSize: 'var(--text-xs)' }}>
                      {tDemand('notPersisted')}
                    </p>
                  )}
                </div>
              ) : (
                <div className="expert-grid">
                  {experts.map((expert) => (
                    <RankedExpertCard key={expert.expert_id} expert={expert} />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Server re-validation is a control, not a detail. Surfacing it lets
              a reviewer see when the model's output was corrected rather than
              trusting a clean-looking classification. It also names the model
              and the latency, which is what makes AI observability real. */}
          {(result.observability.revalidation_notes?.length ?? 0) > 0 && (
            <details className="result__notes">
              <summary>{t('revalidated')}</summary>
              <ul>
                {(result.observability.revalidation_notes ?? []).map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </details>
          )}

          <p className="result__diagnostics">
            {t('diagnostics')}: <code>{result.observability.model ?? '—'}</code> ·{' '}
            <code>{result.observability.prompt_version ?? '—'}</code> ·{' '}
            {result.observability.latency_ms ?? 0}ms · {result.observability.tokens_in ?? 0}/
            {result.observability.tokens_out ?? 0} tokens
          </p>
        </section>
      )}
    </div>
  );
}

function Field({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="result__field">
      <dt>{label}</dt>
      <dd>{value ?? '—'}</dd>
    </div>
  );
}

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

function readErrorCode(body: unknown): string {
  const error = asRecord(asRecord(body)['error']);
  if (typeof error['code'] === 'string') return error['code'];

  const detail = asRecord(asRecord(body)['detail']);
  if (typeof detail['code'] === 'string') return detail['code'];

  return 'INTERNAL_ERROR';
}

/**
 * Lifts the emergency escalation out of the error envelope.
 *
 * Defensive about every level, because this runs on the path where the UI most
 * needs to render something useful and the body is least guaranteed: an
 * emergency response is generated by a different code path from a successful
 * one, and a missing field here must degrade to the generic error rather than
 * throwing and taking the whole island down with it.
 */
function readEscalation(body: unknown): Escalation | null {
  const details = asRecord(asRecord(asRecord(body)['error'])['details']);
  const escalation = details['escalation'];
  if (typeof escalation !== 'object' || escalation === null) return null;

  const row = escalation as Record<string, unknown>;
  if (row['detected'] !== true) return null;

  const contacts = Array.isArray(row['contacts'])
    ? row['contacts'].flatMap((entry) => {
        const contact = asRecord(entry);
        const service = contact['service'];
        const number = contact['number'];
        if (typeof service !== 'string' || typeof number !== 'string') return [];
        return [{ service, number }];
      })
    : [];

  return {
    detected: true,
    country_code: typeof row['country_code'] === 'string' ? row['country_code'] : '',
    contacts,
    message: typeof row['message'] === 'string' ? row['message'] : '',
    flow_halted: row['flow_halted'] === true,
  };
}
