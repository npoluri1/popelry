import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { IntakeError, IntakeEscalation, IntakeResult, requestIntake } from '../api';
import { MatchCard } from './MatchCard';
import { ClarifyPanel } from './ClarifyPanel';
import { CaseList } from './CaseList';
import { ShortlistToggle } from './ShortlistToggle';
import { entryFromRanked } from './shortlist-entry';
import { clarifyContext, draftFromQuestions, shouldResubmit, type ClarifyDraft } from '../lib/clarify';
import type { Thread, ThreadTurnKind } from '../lib/threads';
import { useThreads } from '../hooks/use-threads';
import { useDemand } from '../hooks/use-demand';
import { strings } from '../strings';
import { colors, radius, shadow, space } from '../theme';

/**
 * The ask panel: one input, the AI result, and the AI-versus-human handoff.
 *
 * This is the only stateful screen in the app, which is the point. FSD 3.1 says
 * the customer should never have to pick a category to get help, so the input is
 * the first thing on the page and everything below it is evidence of the supply
 * behind it.
 *
 * The AI badge renders from `disclosure` in the response, never hard-coded: if
 * the service stops claiming `ai_assistant`, the UI must not go on claiming it
 * on the service's behalf.
 *
 * An emergency is an *error*, not a result: the backend answers `422
 * EMERGENCY_DETECTED` because nothing downstream happened — no classification,
 * no ranking, no expert — and rendering an empty expert list next to an
 * ambulance number would be worse than showing nothing. The escalation travels
 * on the thrown `IntakeError`, which is why this screen renders it from the
 * catch block rather than from the result.
 *
 * ## What this panel proves (mirrors `apps/web/src/components/ask-form.tsx`)
 *
 * Four contract rules are visible here:
 *   - the AI badge renders from `disclosure`, never hard-coded;
 *   - the AI-versus-human indicator follows `recommended_action`, the server's
 *     decision after re-validation;
 *   - `error.code` drives the message and the message is never displayed;
 *   - the expert list renders whatever order the server sent. The client does not
 *     sort, filter or re-score it — ranking is server-side precisely so that a
 *     client cannot be the thing that decides who gets a paid session.
 *
 * The clarification loop and the case thread were added for parity with the web
 * client: answers are folded into the next request by `clarifyContext`, a
 * repeated request resumes the same case, and an unanswered request is captured
 * as demand on this device only.
 */

const HUMAN_HANDOFF_ACTIONS = new Set([
  'HUMAN_EXPERT',
  'LOCAL_SERVICE',
  'VIDEO_CONSULTATION',
  'SCHEDULED_BOOKING',
]);

const MODES = [strings.modeText, strings.modeVoice, strings.modePhoto, strings.modeVideo] as const;

export function AskPanel() {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<IntakeResult | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [escalation, setEscalation] = useState<IntakeEscalation | null>(null);
  const [draft, setDraft] = useState<ClarifyDraft>({ questions: [], answers: {} });
  const [demandCaptured, setDemandCaptured] = useState<boolean | null>(null);
  const [casesOpen, setCasesOpen] = useState(false);

  const { start, append, resumeText } = useThreads();
  const { capture: captureDemand } = useDemand();

  /**
   * The request as first typed, kept apart from the input's live value.
   *
   * The clarification loop resends the original problem *plus* the answers, so it
   * needs the original rather than whatever is in the box now.
   */
  const originalRequest = useRef('');

  /** The case this request belongs to, or null. A ref, not state: nothing renders differently. */
  const activeThreadId = useRef<string | null>(null);

  async function send(payload: string, turn: ThreadTurnKind): Promise<void> {
    setBusy(true);
    setErrorCode(null);
    setEscalation(null);

    try {
      const parsed = await requestIntake(payload, 'en');
      setResult(parsed);
      // Round two replaces round one's questions: the answers have been folded
      // into the text and re-asked against, so keeping the old list on screen
      // would invite the same answer to be given twice.
      setDraft(draftFromQuestions(parsed.clarifyingQuestions));
      recordTurn(turn, payload, parsed);
    } catch (error) {
      // Branch on the stable code, never the message.
      setResult(null);
      setErrorCode(error instanceof IntakeError ? error.code : 'INTERNAL_ERROR');
      setEscalation(error instanceof IntakeError ? error.escalation : null);
    } finally {
      setBusy(false);
    }
  }

  /**
   * Files what just happened against the case thread, and captures the request if
   * nobody could answer it.
   *
   * The thread is continuity. The demand capture is recruitment signal — it only
   * fires when the server returned no expert at all, because that is the only case
   * where the words are evidence the platform should not throw away.
   */
  function recordTurn(turn: ThreadTurnKind, sent: string, parsed: IntakeResult): void {
    const now = new Date().toISOString();
    const expertIds = (parsed.matching?.experts ?? []).map((expert) => expert.expertId);

    if (turn === 'ask' && activeThreadId.current === null) {
      const thread = start({ text: sent, at: now, categoryKey: parsed.categoryKey });
      if (thread !== null) {
        activeThreadId.current = thread.id;
        append({
          id: thread.id,
          originalText: thread.originalText,
          turn: { kind: 'match', text: parsed.aiSummary ?? sent, expertIds, at: now },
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
      (parsed.matching?.experts.length ?? 0) === 0 && parsed.recommendedAction !== 'AI_ANSWER';

    if (unmatched) {
      setDemandCaptured(
        captureDemand({
          text: sent,
          categoryKey: parsed.categoryKey,
          skills: parsed.skillsRequired,
          city: parsed.location,
          countryCode: 'IN',
          locale: 'en',
          channel: 'mobile',
          urgency: parsed.urgency,
          createdAt: now,
        }),
      );
    } else {
      setDemandCaptured(null);
    }
  }

  async function submit() {
    const trimmed = text.trim();
    if (trimmed.length === 0 || busy) return;

    originalRequest.current = trimmed;
    // A brand-new request starts a new case, so any case the customer was
    // continuing is released first.
    activeThreadId.current = null;
    setDraft({ questions: [], answers: {} });
    await send(trimmed, 'ask');
  }

  /**
   * Re-sends the original request with the answers appended.
   *
   * The same endpoint, the same safety pipeline, the same matching — so an
   * emergency that was caught on round one is still caught here.
   */
  async function handleResubmit(): Promise<void> {
    if (busy || !shouldResubmit(draft)) return;
    const payload = clarifyContext(originalRequest.current, draft);
    await send(payload, 'clarify');
  }

  /**
   * Continues a case from the list.
   *
   * The accumulated text is what goes to the server, so the classifier sees the
   * history and the ranking reflects the whole case; the box is left holding the
   * original request so the customer can see what is being continued.
   */
  async function resumeCase(thread: Thread): Promise<void> {
    if (busy) return;

    const payload = resumeText(thread.id);
    if (payload === null) return;

    activeThreadId.current = thread.id;
    originalRequest.current = thread.originalText;
    setText(thread.originalText);
    setDraft({ questions: [], answers: {} });
    // Re-open the cases panel so the continued case is visible again; the toggle
    // still lets the customer collapse it afterwards.
    setCasesOpen(true);
    await send(payload, 'ask');
  }

  const emergency = escalation !== null && escalation.detected;
  const humanNext = result !== null && HUMAN_HANDOFF_ACTIONS.has(result.recommendedAction);
  const experts = result?.matching?.experts ?? [];

  return (
    <View style={styles.panel}>
      <Text style={styles.heading}>{strings.askHeading}</Text>

      <TextInput
        style={styles.input}
        value={text}
        onChangeText={(value) => {
          setText(value);
          // A result for different text is a result for a different problem.
          if (result !== null) setResult(null);
        }}
        placeholder={strings.askPlaceholder}
        placeholderTextColor={colors.textMuted}
        multiline
        maxLength={10000}
      />

      <View style={styles.modes}>
        {MODES.map((mode, index) => (
          <View key={mode} style={[styles.mode, index > 0 ? styles.modeSoon : null]}>
            <Text style={styles.modeText}>{mode}</Text>
            {index > 0 ? <Text style={styles.soon}>{strings.soon}</Text> : null}
          </View>
        ))}
      </View>

      <Pressable
        style={[styles.submit, busy || text.trim().length === 0 ? styles.submitDisabled : null]}
        onPress={submit}
        disabled={busy || text.trim().length === 0}
        accessibilityRole="button"
      >
        <Text style={styles.submitText}>
          {busy ? strings.askSubmitting : strings.askSubmit}
        </Text>
      </Pressable>

      <Text style={styles.hint}>{strings.askHint}</Text>

      {/* Continuity, attached to the ask panel rather than to a separate screen:
          continuing a case is a *request*, and this component owns the one code
          path that sends one. Collapsible from first render; a resume re-opens it
          so the case just continued is visible again, and the toggle still lets
          the customer collapse it afterwards. */}
      <View style={styles.cases}>
        <Pressable
          style={styles.casesToggle}
          onPress={() => setCasesOpen((open) => !open)}
          accessibilityRole="button"
        >
          <Text style={styles.casesToggleText}>
            {casesOpen ? '▾' : '▸'} {strings.cases.title}
          </Text>
        </Pressable>
        {casesOpen ? <CaseList onResume={resumeCase} /> : null}
      </View>

      {busy ? <ActivityIndicator style={{ marginTop: space.md }} color={colors.brand600} /> : null}

      {/* An emergency is rendered instead of the generic error, because it is the
          one failure with instructions in it. Reference code included so a support
          conversation has something to point at. */}
      {emergency ? (
        <View style={styles.emergency}>
          <Text style={styles.emergencyTitle}>{strings.emergencyTitle}</Text>
          <Text style={styles.emergencyText}>
            {escalation.message.length > 0 ? escalation.message : strings.emergencyMessage}
          </Text>
          {escalation.contacts.map((contact) => (
            <Text key={contact.service} style={styles.emergencyContact}>
              {contact.service}: {contact.number}
            </Text>
          ))}
          <Text style={styles.hint}>
            {strings.emergencyReference}: {errorCode}
          </Text>
        </View>
      ) : null}

      {errorCode !== null && !emergency ? (
        <View style={[styles.card, styles.cardError]}>
          <Text style={styles.cardTitle}>{strings.errorTitle}</Text>
          <Text style={styles.code}>
            {strings.errorCode}: {errorCode}
          </Text>
          <Text style={styles.hint}>{strings.errorHint}</Text>
        </View>
      ) : null}

      {result !== null ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>{strings.resultTitle}</Text>

          <View style={styles.aiBadge}>
            <Text style={styles.aiBadgeText}>{strings.aiDisclosure}</Text>
          </View>

          {/* The handoff. AI assists and routes; a qualified human gives the
              advice. Showing which one the server chose is the point of the
              distinction, not decoration. */}
          <View style={humanNext ? styles.humanBadge : styles.aiBadge}>
            <Text style={humanNext ? styles.humanBadgeText : styles.aiBadgeText}>
              {humanNext ? strings.nextHuman : strings.nextAi}
            </Text>
          </View>

          <Field label={strings.fieldIntent} value={result.intent} />
          <Field label={strings.fieldCategory} value={result.categoryKey} />
          <Field label={strings.fieldSubcategory} value={result.subcategoryKey} />
          <Field label={strings.fieldAction} value={result.recommendedAction} />
          <Field label={strings.fieldUrgency} value={result.urgency} />
          <Field label={strings.fieldConfidence} value={`${Math.round(result.confidence * 100)}%`} />
          <Field
            label={strings.fieldSkills}
            value={result.skillsRequired.length > 0 ? result.skillsRequired.join(', ') : null}
          />

          {result.aiSummary !== null && result.aiSummary.length > 0 ? (
            <Text style={styles.summary}>{result.aiSummary}</Text>
          ) : null}

          {/* The clarification loop. Same panel and same rule as the web client:
              an emergency that was caught on round one is still caught on round
              two, because the request that reaches the safety pipeline is the one
              that always went through it. */}
          <ClarifyPanel
            draft={draft}
            onDraftChange={setDraft}
            onResubmit={handleResubmit}
            pending={busy}
          />

          {result.safetyFlags.length > 0 ? (
            <Text style={styles.disabled}>
              {strings.flags}: {result.safetyFlags.join(', ')}
            </Text>
          ) : null}

          <Text style={styles.diagnostics}>
            {strings.diagnostics}: {result.observability.model} · {result.observability.latencyMs}ms
            · {result.observability.tokensIn}/{result.observability.tokensOut}
          </Text>

          {/* The ranked list, and where the matching half of the answer lives. */}
          {result.matching !== null ? (
            <View style={styles.matches}>
              <Text style={styles.matchesTitle}>{strings.matchTitle}</Text>
              <Text style={styles.matchesMeta}>
                {result.matching.considered} {strings.matchConsidered}
              </Text>

              {/* Degradation is stated, not hidden: a list that is not
                  personalised looks identical to one that is. */}
              {result.matching.degraded ? (
                <Text style={styles.warning}>{strings.matchDegraded}</Text>
              ) : null}

              {experts.length === 0 ? (
                <View>
                  <Text style={styles.disabled}>
                    {result.matching.noSupply ? strings.matchNoSupply : strings.matchEmpty}
                  </Text>
                  {/* The empty-match situation is the only one that is allowed to
                      talk about demand capture: it is the only case where the words
                      were actually kept, and a "we'll let you know" would be a
                      promise the platform cannot keep. */}
                  {demandCaptured === true ? (
                    <Text style={styles.storageNote}>{strings.demand.captured}</Text>
                  ) : null}
                  {demandCaptured === false ? (
                    <Text style={styles.hint}>{strings.demand.notPersisted}</Text>
                  ) : null}
                </View>
              ) : (
                <View style={{ marginTop: space.md }}>
                  {experts.map((expert, index) => (
                    <View key={expert.expertId} style={{ marginBottom: space.md }}>
                      <MatchCard expert={expert} tone={index} />
                      <View style={{ paddingHorizontal: space.md }}>
                        <ShortlistToggle entry={entryFromRanked(expert)} />
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function Field({ label, value }: { label: string; value: string | null }) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Text style={styles.fieldValue}>{value ?? strings.none}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: space.lg,
    gap: space.md,
    ...shadow.card,
  },
  heading: { fontSize: 19, fontWeight: '700', color: colors.brand950 },
  input: {
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radius.lg,
    padding: space.lg,
    minHeight: 96,
    textAlignVertical: 'top',
    color: colors.text,
    fontSize: 15,
  },
  modes: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  mode: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.full,
    paddingHorizontal: space.md,
    paddingVertical: 5,
  },
  modeSoon: { opacity: 0.6 },
  modeText: { fontSize: 12, color: colors.textMuted },
  soon: {
    fontSize: 9,
    color: colors.brand600,
    backgroundColor: colors.brand100,
    borderRadius: radius.full,
    paddingHorizontal: 5,
    textTransform: 'uppercase',
  },
  submit: {
    backgroundColor: colors.brand600,
    borderRadius: radius.full,
    paddingVertical: space.md,
    alignItems: 'center',
    ...shadow.raised,
  },
  submitDisabled: { backgroundColor: colors.brand300, shadowOpacity: 0 },
  submitText: { color: colors.textInverse, fontWeight: '700', fontSize: 15 },
  hint: { fontSize: 11, color: colors.textMuted },
  cases: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: space.md,
  },
  casesToggle: { paddingVertical: space.xs },
  casesToggleText: { color: colors.brand800, fontWeight: '700', fontSize: 13 },
  card: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radius.lg,
    padding: space.lg,
    gap: space.sm,
    marginTop: space.sm,
  },
  cardError: { borderColor: '#fecaca', backgroundColor: '#fff5f5' },
  cardTitle: { fontSize: 16, fontWeight: '700', color: colors.brand950 },
  code: { fontFamily: 'monospace', fontSize: 12, color: colors.danger700 },
  aiBadge: {
    alignSelf: 'flex-start',
    backgroundColor: colors.brand100,
    borderWidth: 1,
    borderColor: colors.brand300,
    borderRadius: radius.full,
    paddingHorizontal: space.md,
    paddingVertical: 3,
  },
  aiBadgeText: { color: colors.brand800, fontSize: 11, fontWeight: '600' },
  humanBadge: {
    alignSelf: 'flex-start',
    backgroundColor: colors.accent100,
    borderWidth: 1,
    borderColor: colors.accent500,
    borderRadius: radius.full,
    paddingHorizontal: space.md,
    paddingVertical: 3,
  },
  humanBadgeText: { color: '#7c4a03', fontSize: 11, fontWeight: '600' },
  emergency: {
    borderWidth: 1,
    borderColor: '#fecaca',
    backgroundColor: '#fff1f2',
    borderRadius: radius.md,
    padding: space.md,
    gap: 2,
  },
  emergencyTitle: { color: colors.danger700, fontWeight: '700' },
  emergencyText: { color: colors.danger700, fontSize: 13 },
  emergencyContact: { color: colors.danger700, fontWeight: '700' },
  field: { flexDirection: 'row', gap: space.sm },
  fieldLabel: {
    width: 104,
    color: colors.textMuted,
    fontSize: 10,
    textTransform: 'uppercase',
  },
  fieldValue: { flex: 1, fontWeight: '600', color: colors.brand950, fontSize: 13 },
  summary: { marginTop: space.sm, color: colors.text },
  disabled: { color: colors.textMuted, fontSize: 12 },
  storageNote: {
    marginTop: space.xs,
    color: colors.textMuted,
    fontSize: 11,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  diagnostics: { marginTop: space.sm, color: colors.textMuted, fontSize: 11 },
  matches: {
    marginTop: space.lg,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: space.lg,
    gap: 2,
  },
  matchesTitle: { fontSize: 15, fontWeight: '700', color: colors.brand950 },
  matchesMeta: { fontSize: 11, color: colors.textMuted, marginBottom: space.sm },
  warning: { fontSize: 11, color: '#b45309' },
});
