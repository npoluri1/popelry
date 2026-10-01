import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import {
  MAX_ANSWER_CHARS,
  answerQuestion,
  answeredPairs,
  clearAnswer,
  isClarifyComplete,
  nextUnanswered,
  shouldResubmit,
  unansweredCount,
  type ClarifyDraft,
} from '../lib/clarify';
import { strings } from '../strings';
import { colors, radius, space } from '../theme';

/**
 * The clarification loop (RN port of `apps/web/src/components/clarify-panel.tsx`).
 *
 * The web panel's header explains the reasoning; the shape is ported, not
 * rewritten, so the two clients cannot disagree about when a draft is complete.
 * Answers are folded into the next request by `clarifyContext` and the same
 * endpoint is called again, so an emergency on round one is still an emergency on
 * round two — the request that reaches the safety pipeline is the one that always
 * went through it.
 */

export function ClarifyPanel({
  draft,
  onDraftChange,
  onResubmit,
  pending,
}: {
  draft: ClarifyDraft;
  onDraftChange: (draft: ClarifyDraft) => void;
  /** Sends `clarifyContext(original, draft)`. Parent owns the network call. */
  onResubmit: () => void;
  pending: boolean;
}) {
  if (draft.questions.length === 0) return null;

  const complete = isClarifyComplete(draft);
  const remaining = unansweredCount(draft);
  const pairs = answeredPairs(draft);

  return (
    <View style={styles.panel}>
      <Text style={styles.heading}>
        {complete ? strings.clarify.done : `${remaining} ${strings.clarify.titleLeft}`}
      </Text>
      {!complete && <Text style={styles.muted}>{strings.clarify.why}</Text>}

      <View style={{ gap: space.md }}>
        {draft.questions.map((question, index) => (
          <ClarifyQuestionRow
            key={question.q}
            index={index}
            question={question}
            draft={draft}
            onDraftChange={onDraftChange}
          />
        ))}
      </View>

      {pairs.length > 0 && (
        <View style={styles.summary}>
          <Text style={styles.summaryLabel}>
            {pairs.length} {strings.clarify.answer} {strings.clarify.answerAdded}
          </Text>
          {pairs.map((pair) => (
            <View key={pair.q} style={styles.summaryRow}>
              <Text style={styles.summaryQ} numberOfLines={1}>
                {pair.q}
              </Text>
              <Text style={styles.summaryA}>{pair.a}</Text>
            </View>
          ))}
        </View>
      )}

      <Pressable
        style={[styles.submit, pending || !shouldResubmit(draft) ? styles.submitDisabled : null]}
        onPress={onResubmit}
        disabled={pending || !shouldResubmit(draft)}
        accessibilityRole="button"
      >
        <Text style={styles.submitText}>
          {pending ? strings.clarify.resubmitting : strings.clarify.resubmit}
        </Text>
      </Pressable>

      {!complete && <Text style={styles.muted}>{strings.clarify.hint}</Text>}
    </View>
  );
}

function ClarifyQuestionRow({
  index,
  question,
  draft,
  onDraftChange,
}: {
  index: number;
  question: { q: string; type: string; options: readonly string[] };
  draft: ClarifyDraft;
  onDraftChange: (draft: ClarifyDraft) => void;
}) {
  const answer = draft.answers[question.q] ?? '';
  const answered = answer.trim().length > 0;
  const isNext = nextUnanswered(draft)?.q === question.q;

  return (
    <View style={[styles.item, answered ? styles.itemAnswered : null]}>
      <View style={styles.qRow}>
        <View style={styles.index}>
          <Text style={styles.indexText}>{index + 1}</Text>
        </View>
        <Text style={styles.q}>{question.q}</Text>
        {isNext && !answered ? (
          <Text style={styles.nextPill}>{strings.clarify.next}</Text>
        ) : null}
      </View>

      {/* Options are rendered when the server sent them, and are not a substitute
          for the text field. A choice list would cap the answer at what the model
          guessed the options should be. */}
      {question.options.length > 0 && (
        <View style={styles.options}>
          {question.options.map((option) => (
            <Pressable
              key={option}
              style={[styles.chip, answer === option ? styles.chipActive : null]}
              onPress={() => onDraftChange(answerQuestion(draft, question.q, option))}
              accessibilityRole="button"
              accessibilityState={{ selected: answer === option }}
            >
              <Text style={answer === option ? styles.chipTextActive : styles.chipText}>
                {option}
              </Text>
            </Pressable>
          ))}
        </View>
      )}

      <TextInput
        style={styles.input}
        value={answer}
        maxLength={MAX_ANSWER_CHARS}
        onChangeText={(value) => {
          // An emptied box deletes the answer rather than storing an empty one, so
          // the completion invariant still holds and the customer can start over.
          onDraftChange(
            value.trim().length === 0
              ? clearAnswer(draft, question.q)
              : answerQuestion(draft, question.q, value),
          );
        }}
        placeholder={strings.clarify.placeholder}
        placeholderTextColor={colors.textMuted}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.lg,
    padding: space.lg,
    gap: space.md,
    marginTop: space.md,
  },
  heading: { fontSize: 14, fontWeight: '700', color: colors.brand950 },
  muted: { fontSize: 11, color: colors.textMuted },
  item: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: space.md,
    gap: space.sm,
    marginTop: space.sm,
  },
  itemAnswered: { borderColor: colors.brand300 },
  qRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
  index: {
    width: 22,
    height: 22,
    borderRadius: radius.full,
    backgroundColor: colors.brand100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  indexText: { color: colors.brand700, fontSize: 11, fontWeight: '700' },
  q: { flex: 1, fontWeight: '600', color: colors.brand950, fontSize: 13 },
  nextPill: {
    backgroundColor: colors.brand50,
    borderWidth: 1,
    borderColor: colors.brand300,
    borderRadius: radius.full,
    paddingHorizontal: space.sm,
    paddingVertical: 2,
    color: colors.brand700,
    fontSize: 9,
    textTransform: 'uppercase',
  },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.full,
    paddingHorizontal: space.md,
    paddingVertical: 5,
  },
  chipActive: { backgroundColor: colors.brand600, borderColor: colors.brand600 },
  chipText: { color: colors.brand800, fontSize: 12 },
  chipTextActive: { color: colors.textInverse, fontSize: 12, fontWeight: '600' },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radius.md,
    padding: space.md,
    color: colors.text,
    fontSize: 13,
  },
  summary: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: space.md,
    gap: 4,
  },
  summaryLabel: { fontSize: 10, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' },
  summaryRow: { gap: 1 },
  summaryQ: { fontSize: 11, color: colors.textMuted },
  summaryA: { fontSize: 12, color: colors.brand950 },
  submit: {
    backgroundColor: colors.brand600,
    borderRadius: radius.full,
    paddingVertical: space.md,
    alignItems: 'center',
  },
  submitDisabled: { backgroundColor: colors.brand300 },
  submitText: { color: colors.textInverse, fontWeight: '700', fontSize: 14 },
});