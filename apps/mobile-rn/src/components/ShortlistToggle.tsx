import { Pressable, StyleSheet, Text, View } from 'react-native';

import { SHORTLIST_LIMIT, isShortlisted, type ShortlistEntry } from '../lib/shortlist';
import { useShortlist } from '../hooks/use-shortlist';
import { strings } from '../strings';
import { colors, radius, space } from '../theme';

/**
 * The shortlist control, on a card (RN port of
 * `apps/web/src/components/shortlist-toggle.tsx`).
 *
 * `entry` is assembled by the caller from whatever shape the card had — a
 * `RankedExpert` from intake or an `ExpertSeed` from the directory — because the
 * shortlist stores one shape and the two cards do not share one.
 */
export function ShortlistToggle({ entry }: { entry: ShortlistEntry }) {
  const { entries, toggle, rejected, clearRejection } = useShortlist();

  const on = isShortlisted(entries, entry.id);
  const full = !on && entries.length >= SHORTLIST_LIMIT;

  return (
    <View style={styles.control}>
      {/* Never `disabled` when full: a disabled control cannot explain itself.
          Tapping it instead produces the `full` notice, which is the only way to
          say "remove one to add another" in a way a person actually reads. */}
      <Pressable
        style={[styles.toggle, on ? styles.toggleOn : null]}
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
        onPress={() => {
          if (rejected) clearRejection();
          toggle(entry);
        }}
      >
        <Text style={on ? styles.toggleTextOn : styles.toggleText}>
          {on ? '★' : '☆'} {on ? strings.shortlist.added : strings.shortlist.add}
        </Text>
      </Pressable>

      {/* Shown when the list is full, not only after a refused tap. */}
      {full ? (
        <Text style={styles.notice} role="status">
          {strings.shortlist.full}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  control: { gap: space.sm },
  toggle: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.full,
    paddingHorizontal: space.md,
    paddingVertical: 5,
  },
  toggleOn: { backgroundColor: colors.brand600, borderColor: colors.brand600 },
  toggleText: { color: colors.brand800, fontSize: 12, fontWeight: '600' },
  toggleTextOn: { color: colors.textInverse, fontSize: 12, fontWeight: '600' },
  notice: { fontSize: 11, color: colors.textMuted },
});