import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { AvailabilitySlot } from '../availability';
import {
  formatRate,
  initialsFor,
  languageLabel,
  skillLabel,
  type ExpertSeed,
} from '../data/catalog';
import { formatMinor, type PriceEstimate } from '../pricing';
import { strings } from '../strings';
import { avatarGradients, colors, radius, shadow, space } from '../theme';
import { AvailabilityStrip } from './AvailabilityStrip';

/**
 * Expert card.
 *
 * Rating, sessions and repeat rate are given the same visual weight on purpose.
 * A single star rating is the easiest number on a marketplace to game; the FSD's
 * answer is a composite where the parts are visible, so the card shows the parts.
 *
 * `tone` cycles by position rather than by expert id, so two cards side by side
 * never share a gradient and the rail does not look like one repeated card.
 */
export function ExpertCard({
  expert,
  tone,
  availability,
  estimate,
}: {
  expert: ExpertSeed;
  tone: number;
  /**
   * The next windows, when the caller has read them. Optional because the card is
   * also rendered from the bundled seed, where no availability exists — and a card
   * that invents a time is worse than one that shows none.
   */
  availability?: readonly AvailabilitySlot[];
  /**
   * The server-resolved cost estimate, when the caller has read it. Optional for
   * the same reason: a card must never compute a price of its own.
   */
  estimate?: PriceEstimate | null;
}) {
  const gradient = avatarGradients[tone % avatarGradients.length] ?? avatarGradients[0];
  const [from, to] = gradient;

  return (
    <View style={styles.card}>
      <View style={styles.top}>
        <View style={[styles.avatar, { backgroundColor: from }]}>
          <View style={[styles.avatarInner, { backgroundColor: to }]} />
          <Text style={styles.avatarText}>{initialsFor(expert)}</Text>
          <View
            style={[
              styles.dot,
              { backgroundColor: expert.availableNow ? colors.success600 : colors.textMuted },
            ]}
          />
        </View>

        <View style={styles.topText}>
          <View style={styles.nameRow}>
            <Text style={styles.name}>{expert.name}</Text>
            {expert.identityVerified ? (
              <View style={styles.verified}>
                <Text style={styles.verifiedMark}>✓</Text>
                <Text style={styles.verifiedText}>{strings.verified}</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.headline}>{expert.headline}</Text>
          <Text style={styles.availability}>
            {expert.availableNow ? strings.availableNow : strings.bookAhead}
          </Text>
        </View>
      </View>

      <View style={styles.chips}>
        {expert.skills.slice(0, 3).map((skill) => (
          <View style={styles.chip} key={skill}>
            <Text style={styles.chipText}>{skillLabel(skill)}</Text>
          </View>
        ))}
      </View>

      <Text style={styles.languages}>
        {expert.languages.map(languageLabel).join(' · ')}
      </Text>

      <View style={styles.stats}>
        <Stat value={`★ ${expert.rating.toFixed(2)}`} label={strings.ratingLabel} />
        <Stat value={String(expert.sessions)} label={strings.sessions} />
        <Stat value={`${Math.round(expert.repeatRate * 100)}%`} label={strings.repeat} />
      </View>

      <View style={styles.priceRow}>
        <Text style={styles.price}>
          <Text style={styles.priceValue}>{formatRate(expert.rates.IN, 'INR')}</Text>
          {strings.perMinute}
        </Text>
        <Text style={styles.response}>
          {strings.responseRate} {Math.round(expert.responseRate * 100)}%
        </Text>
      </View>

      {estimate ? (
        <Text style={styles.estimate}>
          {strings.estimate} ({estimate.quantity}
          {strings.minutesShort}) · {formatMinor(estimate.totalMinor, estimate.currency)}
        </Text>
      ) : null}

      {availability !== undefined ? (
        <AvailabilityStrip
          slots={availability}
          title={strings.nextSlots}
          emptyLabel={strings.noSlots}
        />
      ) : null}

      {/* The three modes are the shape the product will have in Stage 4. Until
          then each one is a single honest action: scroll up to the ask box. */}
      <View style={styles.actions}>
        {[strings.chat, strings.audio, strings.video].map((label) => (
          <Pressable key={label} style={styles.action} accessibilityRole="button">
            <Text style={styles.actionText}>{label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.lg,
    gap: space.md,
    marginBottom: space.md,
    ...shadow.card,
  },
  top: { flexDirection: 'row', gap: space.md },
  avatar: {
    width: 54,
    height: 54,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  avatarInner: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    left: 0,
    opacity: 0.55,
    borderRadius: radius.full,
  },
  avatarText: { color: colors.textInverse, fontWeight: '700', fontSize: 16 },
  dot: {
    position: 'absolute',
    right: -1,
    bottom: -1,
    width: 15,
    height: 15,
    borderRadius: radius.full,
    borderWidth: 2,
    borderColor: colors.surface,
  },
  topText: { flex: 1, gap: 2 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
  name: { fontSize: 16, fontWeight: '700', color: colors.brand950 },
  verified: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  verifiedMark: { color: colors.success600, fontWeight: '700', fontSize: 12 },
  verifiedText: { color: colors.success600, fontSize: 11, fontWeight: '600' },
  headline: { color: colors.textMuted, fontSize: 13 },
  availability: { marginTop: 4, color: colors.success600, fontSize: 12, fontWeight: '600' },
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
  languages: { color: colors.textMuted, fontSize: 11 },
  stats: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.border,
    paddingVertical: space.md,
  },
  stat: { flex: 1 },
  statValue: { fontWeight: '700', fontSize: 14, color: colors.brand950 },
  statLabel: { fontSize: 10, color: colors.textMuted, textTransform: 'uppercase' },
  priceRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  price: { color: colors.textMuted, fontSize: 13 },
  priceValue: { fontSize: 18, fontWeight: '700', color: colors.brand950 },
  response: { color: colors.textMuted, fontSize: 11 },
  actions: { flexDirection: 'row', gap: space.sm },
  action: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.full,
    paddingVertical: space.sm,
    alignItems: 'center',
  },
  actionText: { color: colors.brand800, fontWeight: '600', fontSize: 13 },
  estimate: { color: colors.brand700, fontSize: 12, fontWeight: '600' },
});
