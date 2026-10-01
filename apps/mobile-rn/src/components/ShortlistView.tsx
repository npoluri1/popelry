import { Pressable, StyleSheet, Text, View } from 'react-native';

import { compareRows, type ShortlistEntry } from '../lib/shortlist';
import { useShortlist } from '../hooks/use-shortlist';
import { formatRate } from '../data/catalog';
import { strings } from '../strings';
import { colors, radius, shadow, space } from '../theme';

/**
 * The shortlist, as a comparison table.
 *
 * The web builds a semantic table with `shortlist-compare.tsx` headers per
 * attribute; RN gets the simplest faithful version of the same decision surface —
 * a row per expert with the attributes called out side by side. Everything that
 * reads an attribute is a pure function over `ShortlistEntry`, so the two clients
 * cannot disagree about a price or a rating.
 */

function currencyCode(entry: ShortlistEntry): 'INR' | 'SGD' {
  return entry.currency === 'SGD' ? 'SGD' : 'INR';
}

export function ShortlistView() {
  const { entries, clear } = useShortlist();
  const rows = compareRows(entries);

  if (rows.length === 0) {
    return (
      <View style={styles.empty}>
        <Text style={styles.title}>{strings.shortlist.title}</Text>
        <Text style={styles.muted}>{strings.shortlist.empty}</Text>
      </View>
    );
  }

  const minRate = Math.min(
    ...rows
      .map((row) => row.pricePerMinuteMinor)
      .filter((value): value is number => value !== null),
  );
  const maxRating = Math.max(
    ...rows.map((row) => row.rating ?? 0),
  );

  return (
    <View style={{ gap: space.md }}>
      <View style={styles.head}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{strings.shortlist.title}</Text>
          <Text style={styles.muted}>{strings.shortlist.subtitle}</Text>
        </View>
        <Text style={styles.muted}>
          {rows.length} {strings.shortlist.limit}
        </Text>
      </View>

      <View style={{ gap: space.md }}>
        {rows.map((entry) => (
          <View style={styles.card} key={entry.id}>
            <View style={styles.cardHead}>
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>{entry.name}</Text>
                <Text style={styles.muted}>{entry.headline}</Text>
              </View>
              <Text style={entry.availableNow ? styles.now : styles.ahead}>
                {entry.availableNow ? strings.shortlist.availableNow : strings.shortlist.bookAhead}
              </Text>
            </View>

            <View style={styles.attrs}>
              <View style={styles.attr}>
                <Text style={styles.attrLabel}>{strings.shortlist.rate}</Text>
                {entry.pricePerMinuteMinor !== null ? (
                  <Text style={styles.attrValue}>
                    {formatRate(entry.pricePerMinuteMinor, currencyCode(entry))}
                    {entry.pricePerMinuteMinor === minRate ? ` · ${strings.shortlist.cheapest}` : ''}
                  </Text>
                ) : (
                  <Text style={styles.muted}>{strings.shortlist.unknown}</Text>
                )}
              </View>

              <View style={styles.attr}>
                <Text style={styles.attrLabel}>{strings.shortlist.rating}</Text>
                {entry.rating !== null ? (
                  <Text style={styles.attrValue}>
                    ★ {entry.rating.toFixed(1)}
                    {entry.rating === maxRating ? ` · ${strings.shortlist.bestRated}` : ''}
                  </Text>
                ) : (
                  <Text style={styles.muted}>{strings.shortlist.unknown}</Text>
                )}
              </View>

              <View style={styles.attr}>
                <Text style={styles.attrLabel}>{strings.shortlist.why}</Text>
                {entry.reasons.length > 0 ? (
                  entry.reasons.map((reason) => (
                    <Text style={styles.reason} key={reason}>
                      {reason}
                    </Text>
                  ))
                ) : (
                  <Text style={styles.muted}>{strings.shortlist.notRanked}</Text>
                )}
              </View>
            </View>
          </View>
        ))}
      </View>

      <Text style={styles.storageNote}>{strings.shortlist.savedHere}</Text>

      <Pressable style={styles.ghost} onPress={clear} accessibilityRole="button">
        <Text style={styles.ghostText}>{strings.shortlist.clear}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  empty: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: space.lg,
    gap: 2,
  },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  title: { fontSize: 20, fontWeight: '700', color: colors.brand950 },
  muted: { fontSize: 11, color: colors.textMuted, marginTop: 2 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.lg,
    gap: space.md,
    ...shadow.card,
  },
  cardHead: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  name: { fontSize: 15, fontWeight: '700', color: colors.brand950 },
  now: { color: colors.success600, fontSize: 11, fontWeight: '600' },
  ahead: { color: colors.textMuted, fontSize: 11 },
  attrs: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: space.md,
    gap: space.sm,
  },
  attr: {},
  attrLabel: {
    fontSize: 10,
    color: colors.textMuted,
    textTransform: 'uppercase',
    fontWeight: '700',
  },
  attrValue: { fontSize: 13, fontWeight: '600', color: colors.brand950 },
  reason: { fontSize: 12, color: colors.brand800 },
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
});