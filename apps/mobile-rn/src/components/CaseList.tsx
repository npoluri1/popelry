import { Pressable, StyleSheet, Text, View } from 'react-native';

import { latestExperts, turnCount, type Thread } from '../lib/threads';
import { strings } from '../strings';
import { colors, radius, shadow, space } from '../theme';

/**
 * The case list (RN port of `apps/web/src/components/case-list.tsx`).
 *
 * A thread is a *case*. Resume stays a button, not a link: continuing a case
 * re-sends the accumulated context through `POST /v1/intake` — the same endpoint,
 * the same safety pipeline, the same server-side ranking — so this component only
 * reports which thread was picked and the parent does the sending, keeping one
 * code path for intake.
 */

export function CaseList({ onResume }: { onResume: (thread: Thread) => void }) {
  const { threads, clear, remove, ready } = useThreadsForList();

  if (!ready) return null;

  if (threads.length === 0) {
    return (
      <View style={styles.empty}>
        <Text style={styles.muted}>{strings.cases.empty}</Text>
      </View>
    );
  }

  return (
    <View style={{ gap: space.md }}>
      <View style={styles.head}>
        <Text style={styles.muted}>
          {threads.length} {threads.length === 1 ? strings.cases.one : strings.cases.many}
        </Text>
        <Pressable style={styles.ghost} onPress={clear} accessibilityRole="button">
          <Text style={styles.ghostText}>{strings.cases.clear}</Text>
        </Pressable>
      </View>

      <View style={{ gap: space.md }}>
        {threads.map((thread) => {
          const experts = latestExperts(thread);
          return (
            <View style={styles.card} key={thread.id}>
              <View style={{ gap: 2 }}>
                <Text style={styles.title}>{thread.title}</Text>
                <Text style={styles.meta}>
                  {thread.status === 'matched' ? strings.cases.matched : strings.cases.open} ·{' '}
                  {turnCount(thread)} {strings.cases.turns}
                  {thread.categoryKey !== null ? ` · ${thread.categoryKey}` : ''}
                </Text>
                <Text style={styles.excerpt} numberOfLines={2}>
                  {thread.originalText}
                </Text>
              </View>

              {experts.length > 0 && (
                <Text style={styles.meta}>
                  {strings.cases.lastExperts}: {experts.join(', ')}
                </Text>
              )}

              <View style={styles.actions}>
                <Pressable
                  style={styles.primary}
                  onPress={() => onResume(thread)}
                  accessibilityRole="button"
                >
                  <Text style={styles.primaryText}>{strings.cases.resume}</Text>
                </Pressable>
                <Pressable
                  style={styles.ghost}
                  onPress={() => remove(thread.id)}
                  accessibilityRole="button"
                  accessibilityLabel={strings.cases.removeOne}
                >
                  <Text style={styles.ghostText}>{strings.cases.removeOne}</Text>
                </Pressable>
              </View>
            </View>
          );
        })}
      </View>

      <Text style={styles.storageNote}>{strings.cases.localOnly}</Text>
    </View>
  );
}

// Local subscription so the list stays a pure view of the store.
import { useThreads } from '../hooks/use-threads';
function useThreadsForList() {
  const state = useThreads();
  return {
    threads: state.threads,
    ready: state.ready,
    clear: state.clear,
    remove: state.remove,
  };
}

const styles = StyleSheet.create({
  empty: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    padding: space.lg,
  },
  muted: { fontSize: 11, color: colors.textMuted },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  ghost: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.full,
    paddingHorizontal: space.md,
    paddingVertical: 6,
  },
  ghostText: { color: colors.brand800, fontSize: 12, fontWeight: '600' },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.lg,
    gap: space.sm,
    ...shadow.card,
  },
  title: { fontSize: 14, fontWeight: '700', color: colors.brand950 },
  meta: { fontSize: 11, color: colors.textMuted },
  excerpt: { marginTop: 2, color: colors.text, fontSize: 12 },
  actions: { flexDirection: 'row', gap: space.sm, marginTop: space.xs },
  primary: {
    flex: 1,
    backgroundColor: colors.brand600,
    borderRadius: radius.full,
    paddingVertical: space.sm,
    alignItems: 'center',
  },
  primaryText: { color: colors.textInverse, fontWeight: '700', fontSize: 13 },
  storageNote: { fontSize: 10, color: colors.textMuted },
});