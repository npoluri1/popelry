import { StyleSheet, Text, View } from 'react-native';

import type { AvailabilitySlot } from '../availability';
import { colors, radius, space } from '../theme';

/**
 * The next bookable windows for one expert.
 *
 * Presentation only. This renders what the server returned, in the server's
 * order, and never derives an extra slot: rule 1 puts the booking decision on the
 * server, and the booking endpoint still refuses a window that was taken between
 * this render and the tap. The strip exists so that refusal is rare — the customer
 * picks from windows the expert actually offered.
 *
 * A drag-and-drop date picker would be a nicer control and a larger claim. The
 * strip says "these are the times", which is exactly as much as the data supports.
 */
export function AvailabilityStrip({
  slots,
  title,
  emptyLabel,
}: {
  slots: readonly AvailabilitySlot[];
  title: string;
  emptyLabel: string;
}) {
  return (
    <View style={styles.wrapper}>
      <Text style={styles.title}>{title}</Text>
      {slots.length === 0 ? (
        <Text style={styles.empty}>{emptyLabel}</Text>
      ) : (
        <View style={styles.row}>
          {slots.map((slot) => (
            <View key={slot.start} style={styles.pill}>
              <Text style={styles.pillText}>{formatSlotLabel(slot.start)}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

/**
 * A short local label for one ISO instant.
 *
 * Returns the raw string when it cannot be parsed rather than "Invalid Date":
 * showing the server's own bytes is honest, and inventing a time is not. Locale
 * comes from the caller so a device set to Telugu does not get English months.
 */
export function formatSlotLabel(start: string, locale = 'en'): string {
  const ms = Date.parse(start);
  if (!Number.isFinite(ms)) return start;
  try {
    return new Date(ms).toLocaleString(locale, {
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return start;
  }
}

const styles = StyleSheet.create({
  wrapper: {
    marginTop: space.md,
  },
  title: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
    marginTop: space.sm,
  },
  pill: {
    paddingHorizontal: space.md,
    paddingVertical: 4,
    borderRadius: radius.full,
    backgroundColor: colors.brand50,
    borderWidth: 1,
    borderColor: colors.brand100,
  },
  pillText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.brand700,
  },
  empty: {
    marginTop: space.xs,
    fontSize: 12,
    color: colors.textMuted,
  },
});
