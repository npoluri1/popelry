import { StyleSheet, Text, View } from 'react-native';

import type { RankedExpert } from '../api';
import { formatRate, skillLabel } from '../data/catalog';
import { strings } from '../strings';
import { colors, radius, shadow, space } from '../theme';

/**
 * A ranked expert from an intake response.
 *
 * Separate from `ExpertCard` on purpose. That card is a profile; this one is an
 * answer, and it carries the score, the reasons and the component breakdown —
 * which is what makes the list *explained* rather than merely sorted. Merging
 * the two would produce one component with a mode flag, and the reasons are the
 * part that matters.
 *
 * Nothing here chooses an expert or re-orders a list. The server ranked it; the
 * client renders that order, because a client that can re-rank is a client that
 * can be the thing deciding who gets a paid session.
 */

/** Component names are API keys; these are how they read to a person. */
const COMPONENT_LABELS: Record<string, string> = {
  skill_fit: 'Skill fit',
  trust: 'Trust',
  availability: 'Availability',
  language: 'Language',
  price: 'Price',
};

export function MatchCard({ expert, tone }: { expert: RankedExpert; tone: number }) {
  const price =
    expert.pricePerMinuteMinor === null
      ? null
      : formatRate(expert.pricePerMinuteMinor, expert.currency === 'SGD' ? 'SGD' : 'INR');

  return (
    <View style={[styles.card, tone % 2 === 1 ? styles.cardAlt : null]}>
      <View style={styles.top}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>
            {expert.name
              .split(/\s+/)
              .filter(Boolean)
              .slice(0, 2)
              .map((part) => part.charAt(0))
              .join('')
              .toUpperCase() || '?'}
          </Text>
        </View>

        <View style={styles.topText}>
          <View style={styles.nameRow}>
            <Text style={styles.name}>{expert.name}</Text>
            <View style={styles.score}>
              <Text style={styles.scoreText}>{expert.score.toFixed(1)}</Text>
            </View>
          </View>
          <Text style={styles.headline}>{expert.headline}</Text>
          <Text style={styles.meta}>
            {expert.availableNow ? strings.availableNow : strings.bookAhead}
            {expert.city !== null && expert.city.length > 0 ? ` · ${expert.city}` : ''}
          </Text>
        </View>
      </View>

      {expert.matchedSkills.length > 0 ? (
        <View style={styles.chips}>
          {expert.matchedSkills.slice(0, 4).map((skill) => (
            <View style={styles.chip} key={skill}>
              <Text style={styles.chipText}>{skillLabel(skill)}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {/* The explanation. This is the whole difference between a ranked list and
          a sorted one: the customer sees which of their requirements was met. */}
      {expert.reasons.length > 0 ? (
        <View style={styles.reasons}>
          <Text style={styles.reasonsLabel}>{strings.matchReasons}</Text>
          {expert.reasons.map((reason) => (
            <Text style={styles.reason} key={reason}>
              ✓ {reason}
            </Text>
          ))}
        </View>
      ) : null}

      {expert.warnings.length > 0 ? (
        <View style={{ gap: 2 }}>
          {expert.warnings.map((warning) => (
            <Text style={styles.warning} key={warning}>
              {warning}
            </Text>
          ))}
        </View>
      ) : null}

      {expert.components.length > 0 ? (
        <View style={styles.breakdown}>
          <Text style={styles.breakdownLabel}>{strings.matchBreakdown}</Text>
          {expert.components.map((component) => (
            <View style={styles.breakdownRow} key={component.name}>
              <Text style={styles.breakdownKey}>
                {COMPONENT_LABELS[component.name] ?? component.name}
              </Text>
              <Text style={styles.breakdownValue}>
                {Math.round(component.value * 100)}% × {component.weight}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      <View style={styles.priceRow}>
        {price !== null ? (
          <Text style={styles.price}>
            <Text style={styles.priceValue}>{price}</Text>
            {strings.perMinute}
          </Text>
        ) : (
          <Text style={styles.price}>{strings.rateOnRequest}</Text>
        )}
        {expert.ratingCount > 0 ? (
          <Text style={styles.rating}>
            ★ {expert.ratingAvg.toFixed(1)} ({expert.ratingCount})
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.brand300,
    padding: space.lg,
    gap: space.md,
    marginBottom: space.md,
    ...shadow.card,
  },
  // Alternating tone so a stack of ranked cards does not read as one repeated
  // block. Position-based, like the avatar gradients.
  cardAlt: { borderColor: colors.brand100 },

  top: { flexDirection: 'row', gap: space.md },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: radius.full,
    backgroundColor: colors.brand700,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: colors.textInverse, fontWeight: '700', fontSize: 14 },
  topText: { flex: 1, gap: 2 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
  name: { fontSize: 15, fontWeight: '700', color: colors.brand950 },
  score: {
    backgroundColor: colors.brand600,
    borderRadius: radius.full,
    paddingHorizontal: space.sm,
    paddingVertical: 2,
  },
  scoreText: { color: colors.textInverse, fontWeight: '700', fontSize: 11 },
  headline: { color: colors.textMuted, fontSize: 12 },
  meta: { marginTop: 3, color: colors.textMuted, fontSize: 11 },

  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: {
    backgroundColor: colors.brand50,
    borderWidth: 1,
    borderColor: colors.brand100,
    borderRadius: radius.full,
    paddingHorizontal: space.md,
    paddingVertical: 3,
  },
  chipText: { color: colors.brand700, fontSize: 11, fontWeight: '500' },

  reasons: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.md,
    padding: space.md,
    gap: 2,
  },
  reasonsLabel: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    color: colors.textMuted,
    marginBottom: 2,
  },
  reason: { color: colors.brand800, fontSize: 12 },

  // Amber, not red: "no slots this week" is information, not a failure.
  warning: { color: '#b45309', fontSize: 11 },

  breakdown: { gap: 2 },
  breakdownLabel: { fontSize: 10, fontWeight: '700', color: colors.textMuted },
  breakdownRow: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md },
  breakdownKey: { color: colors.textMuted, fontSize: 11 },
  breakdownValue: { color: colors.textMuted, fontSize: 11 },

  priceRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  price: { color: colors.textMuted, fontSize: 13 },
  priceValue: { fontSize: 17, fontWeight: '700', color: colors.brand950 },
  rating: { color: colors.textMuted, fontSize: 11 },
});
