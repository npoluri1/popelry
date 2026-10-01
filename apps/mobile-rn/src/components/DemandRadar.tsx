import { Pressable, StyleSheet, Text, View } from 'react-native';

import { aggregateDemand, isStrongSignal, radarSize, type DemandRecord, type DemandSignal } from '../lib/demand';
import { skillLabel } from '../data/catalog';
import { useDemand } from '../hooks/use-demand';
import { strings } from '../strings';
import { colors, radius, shadow, space } from '../theme';

/**
 * The radar (RN port of `apps/web/src/components/demand-radar.tsx`).
 *
 * A view of *this device's* unanswered requests, not a platform-wide dashboard.
 * It is deliberately not presented as "demand across all of India", because that
 * would be a claim about data this device does not have. And it is not a waitlist:
 * there is no server queue, no email, no push, and the copy says so out loud.
 */

export function DemandRadar() {
  const { queue, ready, clear } = useDemand();

  // Memory store, always ready — but keeping the check mirrors the web component
  // and costs nothing if AsyncStorage hydration is added behind the seam later.
  if (!ready) return null;

  if (queue.length === 0) return <EmptyRadar />;

  const signals = aggregateDemand(queue);
  const people = radarSize(queue);
  const strongest = signals.find((signal) => isStrongSignal(signal)) ?? null;
  const top = signals[0]?.count ?? 1;

  return (
    <View style={{ gap: space.md }}>
      <View style={styles.head}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{strings.demand.title}</Text>
          <Text style={styles.muted}>{strings.demand.subtitle}</Text>
        </View>
        <Text style={styles.muted}>{people} {strings.demand.customers}</Text>
      </View>

      {strongest !== null && (
        <View style={styles.strongBadge}>
          <Text style={styles.strongText}>
            {strings.demand.strong}: {labelFor(strongest)} ({strongest.count})
          </Text>
        </View>
      )}

      {signals.length === 0 ? (
        <Text style={styles.muted}>{strings.demand.unclassified}</Text>
      ) : (
        <View style={{ gap: space.sm }}>
          {signals.map((signal) => (
            <View style={styles.row} key={`${signal.dimension}:${signal.key}`}>
              <View style={styles.rowTop}>
                <Text style={styles.rowKey}>
                  {labelFor(signal)}
                  {isStrongSignal(signal) ? null : (
                    <Text style={styles.muted}> · {strings.demand.weak}</Text>
                  )}
                </Text>
                <Text style={styles.rowCount}>
                  {signal.count} {strings.demand.customers}
                  {signal.peakUrgency !== null ? ` · ${signal.peakUrgency}` : ''}
                </Text>
              </View>

              <View style={styles.track}>
                <View
                  style={[
                    styles.fill,
                    isStrongSignal(signal) ? null : styles.fillWeak,
                    { width: `${Math.round((signal.count / top) * 100)}%` },
                  ]}
                />
              </View>
            </View>
          ))}
        </View>
      )}

      {/* Radius is `View` with a numeric width only; RN needs the flex parent. */}
      {queue.length > 0 && (
        <View style={styles.requests}>
          <Text style={styles.requestsLabel}>
            {strings.demand.showRequests} ({queue.length})
          </Text>
          {queue.map((record) => (
            <View style={styles.requestRow} key={record.id}>
              <Text style={styles.requestText}>{record.text}</Text>
              <Text style={styles.muted}>{describeRecord(record)}</Text>
            </View>
          ))}
        </View>
      )}

      <Text style={styles.storageNote}>{strings.demand.captured}</Text>

      <Pressable style={styles.ghost} onPress={clear} accessibilityRole="button">
        <Text style={styles.ghostText}>{strings.demand.clear}</Text>
      </Pressable>
    </View>
  );
}

function EmptyRadar() {
  return (
    <View style={styles.empty}>
      <Text style={styles.title}>{strings.demand.title}</Text>
      <Text style={styles.muted}>{strings.demand.empty}</Text>
      <Text style={styles.muted}>{strings.demand.emptyWhy}</Text>
    </View>
  );
}

/**
 * A skill key reads as a skill; a category key stays a category key.
 */
function labelFor(signal: DemandSignal): string {
  return signal.dimension === 'skill' ? skillLabel(signal.key) : signal.key;
}

function describeRecord(record: DemandRecord): string {
  return [
    record.city,
    record.categoryKey,
    record.skills.map((skill) => skillLabel(skill)).join(', '),
    record.urgency,
    record.channel,
  ]
    .filter((part): part is string => part !== null && part.length > 0)
    .join(' · ');
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  title: { fontSize: 20, fontWeight: '700', color: colors.brand950 },
  muted: { fontSize: 11, color: colors.textMuted, marginTop: 2 },
  strongBadge: {
    alignSelf: 'flex-start',
    backgroundColor: colors.accent100,
    borderWidth: 1,
    borderColor: colors.accent500,
    borderRadius: radius.full,
    paddingHorizontal: space.md,
    paddingVertical: 5,
  },
  strongText: { color: '#7c4a03', fontSize: 12, fontWeight: '600' },
  row: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.md,
    gap: space.sm,
    ...shadow.card,
  },
  rowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  rowKey: { flex: 1, fontWeight: '600', color: colors.brand950, fontSize: 13 },
  rowCount: { color: colors.textMuted, fontSize: 11 },
  track: {
    height: 6,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceMuted,
    overflow: 'hidden',
  },
  fill: { height: 6, borderRadius: radius.full, backgroundColor: colors.brand600 },
  fillWeak: { backgroundColor: colors.brand300 },
  requests: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: space.md,
    gap: space.sm,
  },
  requestsLabel: { fontSize: 11, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' },
  requestRow: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: space.md,
    gap: 2,
  },
  requestText: { color: colors.text, fontSize: 12 },
  storageNote: { fontSize: 10, color: colors.textMuted },
  ghost: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.full,
    paddingHorizontal: space.md,
    paddingVertical: 6,
  },
  ghostText: { color: colors.brand800, fontSize: 12, fontWeight: '600' },
  empty: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: space.lg,
    gap: 2,
  },
});