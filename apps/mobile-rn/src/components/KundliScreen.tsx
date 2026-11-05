import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { fetchKundli, type BirthDetails, type Kundli } from '../astrology';
import { COUNTRY_CODE } from '../config';
import { strings } from '../strings';
import { colors, radius, shadow, space } from '../theme';

/**
 * Kundli — option 6 of the AstroTalk map: the birth chart.
 *
 * The client sends birth details and renders what comes back. It never computes
 * anything: the ephemeris, the sidereal zodiac and the whole-sign houses live on
 * the AI platform, so a chart does not change with the app version a customer
 * happens to have installed, and there is not a second engine to keep honest.
 *
 * The offset is derived from the market the app is configured for rather than
 * read from the device, because the device timezone is where the person is now
 * and the chart needs where they were born — a mismatch there shifts the
 * ascendant by minutes of arc, which is precisely the number that matters.
 */
const utcOffsetFor = (countryCode: string): number => (countryCode === 'SG' ? 480 : 330);

type Draft = { name: string; birthDate: string; birthTime: string; place: string };

const EMPTY: Draft = { name: '', birthDate: '', birthTime: '12:00', place: '' };

export function KundliScreen() {
  const t = strings.tools.kundli;
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [chart, setChart] = useState<Kundli | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const field = (key: keyof Draft, label: string, placeholder: string, hint?: string) => (
    <View style={styles.field} key={key}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={styles.input}
        value={draft[key]}
        onChangeText={(value) => setDraft((previous) => ({ ...previous, [key]: value }))}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        autoCapitalize="none"
        autoCorrect={false}
        accessibilityLabel={label}
        {...(hint === undefined ? {} : { accessibilityHint: hint })}
      />
    </View>
  );

  const submit = async () => {
    if (draft.birthDate.trim().length === 0 || draft.place.trim().length === 0) {
      setError(t.invalid);
      return;
    }
    setBusy(true);
    setError(null);
    const birth: BirthDetails = {
      name: draft.name.trim(),
      birthDate: draft.birthDate.trim(),
      birthTime: draft.birthTime.trim().length === 0 ? '12:00' : draft.birthTime.trim(),
      place: draft.place.trim(),
      countryCode: COUNTRY_CODE,
      utcOffsetMinutes: utcOffsetFor(COUNTRY_CODE),
    };
    const result = await fetchKundli(birth);
    setBusy(false);
    if (result === null) {
      setError(t.unavailable);
      return;
    }
    setChart(result);
  };

  return (
    <View style={styles.card}>
      <Text style={styles.title}>{t.title}</Text>
      <Text style={styles.subtitle}>{t.subtitle}</Text>

      {field('name', t.nameLabel, t.namePlaceholder)}
      <View style={styles.row}>
        <View style={styles.rowItem}>{field('birthDate', t.dateLabel, t.datePlaceholder)}</View>
        <View style={styles.rowItem}>{field('birthTime', t.timeLabel, t.timePlaceholder)}</View>
      </View>
      {field('place', t.placeLabel, t.placePlaceholder)}

      {error !== null ? (
        <Text style={styles.error} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}

      <Pressable
        style={[styles.cta, busy && styles.ctaBusy]}
        onPress={() => void submit()}
        disabled={busy}
        accessibilityRole="button"
      >
        {busy ? (
          <ActivityIndicator color={colors.textInverse} />
        ) : (
          <Text style={styles.ctaText}>{t.submit}</Text>
        )}
      </Pressable>

      {chart === null && !busy && error === null ? <Text style={styles.notice}>{t.empty}</Text> : null}

      {chart !== null ? (
        <View style={styles.chart}>
          <Text style={styles.chartMeta}>
            {chart.name} · {chart.place}
          </Text>

          <View style={styles.facts}>
            <Fact label={t.lagna} value={`${chart.lagna.rashiEn} (${chart.lagna.rashi})`} />
            <Fact label={t.moonSign} value={chart.moonSign.rashiEn} />
            <Fact label={t.sunSign} value={chart.sunSign.rashiEn} />
            <Fact label={t.nakshatra} value={`${chart.nakshatra.name} · ${t.pada} ${chart.nakshatra.pada}`} />
          </View>

          <Text style={styles.sectionTitle}>{t.planets}</Text>
          <View style={styles.planets}>
            {chart.planets.map((planet) => (
              <View key={`${planet.name}-${planet.house}`} style={styles.planet}>
                <Text style={styles.planetName}>
                  {planet.name}
                  {planet.retrograde ? ` (${t.retrograde})` : ''}
                </Text>
                <Text style={styles.planetMeta}>
                  {planet.rashiEn} · {t.house} {planet.house} · {planet.degreeInSign.toFixed(2)}°
                </Text>
              </View>
            ))}
          </View>

          <Text style={styles.sectionTitle}>{t.doshas}</Text>
          <Text style={styles.body}>
            {chart.doshas.length === 0 ? t.noDoshas : chart.doshas.join(' · ')}
          </Text>

          <Text style={styles.sectionTitle}>{t.lucky}</Text>
          <Text style={styles.body}>
            {chart.lucky.number} · {chart.lucky.color} · {chart.lucky.day}
          </Text>

          <View style={styles.badge}>
            <Text style={styles.badgeText}>{t.aiLabel}</Text>
          </View>
          <Text style={styles.disclaimer}>{t.disclaimer}</Text>
        </View>
      ) : null}
    </View>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.fact}>
      <Text style={styles.factLabel}>{label}</Text>
      <Text style={styles.factValue}>{value}</Text>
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
  field: { gap: 4 },
  row: { flexDirection: 'row', gap: space.sm },
  rowItem: { flex: 1 },
  label: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    paddingVertical: space.sm + 2,
    fontSize: 14,
    color: colors.text,
    backgroundColor: colors.surfaceSubtle,
  },
  error: { fontSize: 13, color: colors.danger700 },
  cta: {
    backgroundColor: colors.brand600,
    borderRadius: radius.full,
    paddingVertical: space.md,
    alignItems: 'center',
    ...shadow.raised,
  },
  ctaBusy: { backgroundColor: colors.brand700 },
  ctaText: { color: colors.textInverse, fontWeight: '700', fontSize: 14 },
  notice: { fontSize: 13, color: colors.textMuted },
  chart: { gap: space.sm },
  chartMeta: {
    fontSize: 11,
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  fact: {
    flexGrow: 1,
    minWidth: '46%',
    backgroundColor: colors.brandTint,
    borderRadius: radius.md,
    padding: space.md,
    gap: 2,
  },
  factLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.brand700,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  factValue: { fontSize: 14, fontWeight: '600', color: colors.brand950 },
  sectionTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.brand700,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginTop: space.xs,
  },
  planets: { gap: 4 },
  planet: { flexDirection: 'row', justifyContent: 'space-between', gap: space.sm },
  planetName: { fontSize: 13, fontWeight: '600', color: colors.text },
  planetMeta: { fontSize: 12, color: colors.textMuted },
  body: { fontSize: 13, color: colors.text, lineHeight: 19 },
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
});
