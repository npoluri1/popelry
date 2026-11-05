import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import {
  fetchHoroscope,
  HOROSCOPE_PERIODS,
  SIGNS,
  type Horoscope,
  type HoroscopePeriod,
} from '../astrology';
import { strings } from '../strings';
import { colors, radius, shadow, space } from '../theme';

/**
 * Daily horoscope — option 5 of the AstroTalk map, and the habit feature every
 * consultation app leads with.
 *
 * Twelve signs, four periods, one GET to the AI platform, which is reachable
 * directly from a native client (see `AI_PLATFORM_URL`) because the Java
 * backend has no astrology endpoint to proxy through the way the web app does.
 * The sign grid is always rendered so the first tap is instant, and readings
 * are cached per (sign, period) in state so tabbing back does not re-fetch.
 *
 * The AI label and the disclaimer are rendered with the reading, not once at
 * the bottom of the screen: FSD 8.8 requires the customer to know what they are
 * reading at the point they read it.
 */
export function HoroscopeScreen() {
  const [sign, setSign] = useState(0);
  const [period, setPeriod] = useState<HoroscopePeriod>('daily');
  const [reading, setReading] = useState<Horoscope | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Key -> reading, so switching back to a sign already read is instant.
  const [cache, setCache] = useState<Record<string, Horoscope>>({});

  const load = useCallback(async (nextSign: number, nextPeriod: HoroscopePeriod) => {
    const key = `${nextSign}:${nextPeriod}`;
    setBusy(true);
    setError(null);
    const { reading: fresh, error: failure } = await fetchHoroscope(nextSign, nextPeriod);
    if (fresh === null) {
      setError(failure ?? strings.tools.horoscope.unavailable);
      setBusy(false);
      return;
    }
    setReading(fresh);
    setCache((previous) => ({ ...previous, [key]: fresh }));
    setBusy(false);
  }, []);

  useEffect(() => {
    void load(sign, period);
    // On mount only: the first reading is for the default sign and period, and
    // every later one is triggered by a tap below, which already knows its args.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pickSign = (nextSign: number) => {
    setSign(nextSign);
    const cached = cache[`${nextSign}:${period}`];
    if (cached) setReading(cached);
    else void load(nextSign, period);
  };

  const pickPeriod = (nextPeriod: HoroscopePeriod) => {
    setPeriod(nextPeriod);
    const cached = cache[`${sign}:${nextPeriod}`];
    if (cached) setReading(cached);
    else void load(sign, nextPeriod);
  };

  const t = strings.tools.horoscope;

  return (
    <View style={styles.card}>
      <Text style={styles.title}>{t.title}</Text>
      <Text style={styles.subtitle}>{t.subtitle}</Text>

      <Text style={styles.groupLabel}>{t.signsLabel}</Text>
      <View style={styles.signGrid}>
        {SIGNS.map((entry) => (
          <Pressable
            key={entry.key}
            style={[styles.sign, sign === entry.index && styles.signActive]}
            onPress={() => pickSign(entry.index)}
            accessibilityRole="tab"
            accessibilityState={{ selected: sign === entry.index }}
          >
            <Text style={styles.signGlyph}>{entry.glyph}</Text>
            <Text style={[styles.signName, sign === entry.index && styles.signNameActive]}>
              {entry.en}
            </Text>
          </Pressable>
        ))}
      </View>

      <View style={styles.periods}>
        {HOROSCOPE_PERIODS.map((entry) => (
          <Pressable
            key={entry}
            style={[styles.period, period === entry && styles.periodActive]}
            onPress={() => pickPeriod(entry)}
            accessibilityRole="tab"
            accessibilityState={{ selected: period === entry }}
          >
            <Text style={[styles.periodText, period === entry && styles.periodTextActive]}>
              {t.periods[entry]}
            </Text>
          </Pressable>
        ))}
      </View>

      {error !== null ? (
        <Text style={styles.error} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}

      {busy && reading === null ? (
        <View style={styles.loading}>
          <ActivityIndicator color={colors.brand600} />
        </View>
      ) : null}

      {reading !== null ? (
        <View style={styles.reading} aria-busy={busy}>
          <Text style={styles.meta}>
            {reading.sign} · {reading.signEn} · {t.periods[period]} · {reading.date}
          </Text>
          <Text style={styles.headline}>{reading.headline}</Text>

          <View style={styles.sections}>
            {(
              [
                ['career', reading.career],
                ['love', reading.love],
                ['health', reading.health],
                ['finance', reading.finance],
              ] as const
            ).map(([key, value]) => (
              <View key={key} style={styles.section}>
                <Text style={styles.sectionLabel}>{t.sections[key]}</Text>
                <Text style={styles.sectionBody}>{value}</Text>
              </View>
            ))}
          </View>

          <View style={styles.lucky}>
            <Text style={styles.luckyItem}>
              {t.luckyNumber} {reading.lucky.number}
            </Text>
            <Text style={styles.luckyItem}>
              {t.luckyColor} {reading.lucky.color}
            </Text>
            <Text style={styles.luckyItem}>
              {t.luckyWindow} {reading.lucky.window}
            </Text>
          </View>

          <Text style={styles.line}>
            <Text style={styles.lineLabel}>{t.doLabel} </Text>
            {reading.do}
          </Text>
          <Text style={styles.line}>
            <Text style={styles.lineLabel}>{t.avoidLabel} </Text>
            {reading.avoid}
          </Text>

          <View style={styles.badge}>
            <Text style={styles.badgeText}>{t.aiLabel}</Text>
          </View>
          <Text style={styles.disclaimer}>{reading.disclaimer || t.disclaimerFallback}</Text>
        </View>
      ) : error === null && !busy ? (
        <Text style={styles.prompt}>{t.prompt}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: space.lg,
    gap: space.md,
    ...shadow.card,
  },
  title: { fontSize: 17, fontWeight: '700', color: colors.brand950 },
  subtitle: { fontSize: 13, color: colors.textMuted, lineHeight: 19 },
  groupLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  signGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  sign: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radius.full,
    paddingHorizontal: space.md,
    paddingVertical: 6,
  },
  signActive: { borderColor: colors.brand600, backgroundColor: colors.brandTint },
  signGlyph: { fontSize: 13, color: colors.brand700 },
  signName: { fontSize: 12, color: colors.textMuted, fontWeight: '600' },
  signNameActive: { color: colors.brand800 },
  periods: { flexDirection: 'row', gap: space.sm },
  period: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.full,
    paddingVertical: space.sm,
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
  },
  periodActive: { borderColor: colors.brand600, backgroundColor: colors.brand600 },
  periodText: { fontSize: 12, fontWeight: '600', color: colors.textMuted },
  periodTextActive: { color: colors.textInverse },
  error: { fontSize: 13, color: colors.danger700 },
  loading: { paddingVertical: space.xl, alignItems: 'center' },
  reading: { gap: space.sm },
  meta: { fontSize: 11, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.4 },
  headline: { fontSize: 19, fontWeight: '700', color: colors.brand950, lineHeight: 25 },
  sections: { gap: space.sm },
  section: { gap: 2 },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.brand700,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  sectionBody: { fontSize: 13, color: colors.text, lineHeight: 19 },
  lucky: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
    backgroundColor: colors.accentTint,
    borderRadius: radius.md,
    padding: space.md,
    borderWidth: 1,
    borderColor: colors.accent100,
  },
  luckyItem: { fontSize: 12, color: colors.accent600, fontWeight: '600' },
  line: { fontSize: 13, color: colors.text, lineHeight: 19 },
  lineLabel: { fontWeight: '700', color: colors.brand800 },
  badge: {
    alignSelf: 'flex-start',
    backgroundColor: colors.brandTint,
    borderRadius: radius.full,
    paddingHorizontal: space.md,
    paddingVertical: 4,
    marginTop: space.xs,
  },
  badgeText: { fontSize: 11, color: colors.brand800, fontWeight: '700' },
  disclaimer: { fontSize: 11, color: colors.textMuted, lineHeight: 16 },
  prompt: { fontSize: 13, color: colors.textMuted },
});
