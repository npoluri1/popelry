import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { fetchExperts } from './src/api';
import {
  fetchExpertAvailability,
  nextAvailableSlots,
  type AvailabilitySlot,
} from './src/availability';
import { fetchEstimate, type PriceEstimate } from './src/pricing';
import { AskPanel } from './src/components/AskPanel';
import { ExpertCard } from './src/components/ExpertCard';
import { ShortlistToggle } from './src/components/ShortlistToggle';
import { ShortlistView } from './src/components/ShortlistView';
import { DemandRadar } from './src/components/DemandRadar';
import { CaseList } from './src/components/CaseList';
import { AccountScreen } from './src/components/AccountScreen';
import { ConsultationsView } from './src/components/ConsultationsView';
import { HoroscopeScreen } from './src/components/HoroscopeScreen';
import { KundliScreen } from './src/components/KundliScreen';
import { WalletScreen } from './src/components/WalletScreen';
import { PrivacyScreen } from './src/components/PrivacyScreen';
import { entryFromSeed } from './src/components/shortlist-entry';
import {
  CATEGORY_SEEDS,
  EXPERT_SEEDS,
  LANGUAGE_LABELS,
  type ExpertSeed,
} from './src/data/catalog';
import { strings } from './src/strings';
import { colors, radius, shadow, space } from './src/theme';

/**
 * Home screen.
 *
 * Order is the product decision: hero, then the ask panel, then the supply
 * (categories, experts, trust). Putting the category grid first turns a
 * problem-first product into a directory, which is the thing FSD 3.1 says not
 * to build.
 *
 * A single ScrollView rather than a navigation library. There is exactly one
 * destination and no back stack; a router here would be scaffolding for screens
 * that do not exist. The parity additions — shortlist, cases, the demand radar,
 * live consultations and the account — are reached by the bottom tab bar, which
 * is app state rather than navigation: each is a view over a store the home
 * screen already feeds, so the "no router" rule still holds and there is still
 * no back stack.
 *
 * The expert rail reads `GET /v1/experts` and keeps the bundled seed as its
 * fallback. Three states, and the difference between the last two is the point:
 * `source === 'api'` means real, active, verified, published profiles; `seed`
 * means the directory could not be read and the illustrative rows are showing,
 * which the notice under the rail says out loud. An empty list is not a state
 * this can be in by accident, because a failed read falls back rather than
 * rendering nothing.
 */
type Tab = 'home' | 'shortlist' | 'cases' | 'radar' | 'tools' | 'privacy' | 'account';

/** The option screens behind the Tools tab — item M6's horoscope/kundli/wallet. */
type Tool = 'horoscope' | 'kundli' | 'wallet';

export default function App() {
  const [tab, setTab] = useState<Tab>('home');
  const [tool, setTool] = useState<Tool>('horoscope');
  const [experts, setExperts] = useState<readonly ExpertSeed[]>(EXPERT_SEEDS);
  const [expertSource, setExpertSource] = useState<'api' | 'seed'>('seed');
  // Availability per expert, keyed by id. Empty for the seed list, which is why
  // the card treats the prop as optional: an illustrative profile has no real
  // windows, and inventing one would be the exact lie the seed notice warns about.
  const [availabilityByExpert, setAvailabilityByExpert] = useState<
    Record<string, readonly AvailabilitySlot[]>
  >({});
  // Server-resolved cost estimates, keyed by id, for the same reason: the card
  // must never compute a price, so the number it shows comes from the backend.
  const [estimateByExpert, setEstimateByExpert] = useState<Record<string, PriceEstimate | null>>(
    {},
  );

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      const fromApi = await fetchExperts(EXPERT_SEEDS.length);
      // StrictMode mounts twice in development; a late response from the first
      // mount must not overwrite the second one's data.
      if (cancelled || fromApi === null || fromApi.length === 0) return;
      setExperts(fromApi);
      setExpertSource('api');
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (expertSource !== 'api') return;
    let cancelled = false;

    void (async () => {
      // One request per displayed expert. The rail is small, and the alternative —
      // a batch availability endpoint — does not exist yet; when it does, this is
      // the one place that changes.
      const entries = await Promise.all(
        experts.map(async (expert) => {
          const [slots, estimate] = await Promise.all([
            fetchExpertAvailability(expert.id),
            fetchEstimate(expert.id),
          ]);
          return { id: expert.id, slots: nextAvailableSlots(slots), estimate } as const;
        }),
      );
      if (cancelled) return;
      setAvailabilityByExpert(Object.fromEntries(entries.map((entry) => [entry.id, entry.slots])));
      setEstimateByExpert(Object.fromEntries(entries.map((entry) => [entry.id, entry.estimate])));
    })();

    return () => {
      cancelled = true;
    };
  }, [experts, expertSource]);

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />

      <View style={styles.header}>
        <View style={styles.brandMark}>
          <Text style={styles.brandMarkText}>✦</Text>
        </View>
        <Text style={styles.brandName}>{strings.appName}</Text>
        <View style={styles.locale}>
          <Text style={styles.localeText}>EN</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {tab === 'shortlist' ? (
          <View style={styles.section}>
            <ShortlistView />
          </View>
        ) : tab === 'cases' ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{strings.cases.title}</Text>
            <Text style={styles.sectionSubtitle}>{strings.cases.subtitle}</Text>
            <View style={{ marginTop: space.md }}>
              <CaseList onResume={() => setTab('home')} />
            </View>
            {/* Signed in: the backend's consultations, with the live socket the
                session token opens (item S10). Signed out: it says so rather
                than rendering an empty list that reads as "you have nothing". */}
            <ConsultationsView onSignIn={() => setTab('account')} />
          </View>
        ) : tab === 'radar' ? (
          <View style={styles.section}>
            <DemandRadar />
          </View>
        ) : tab === 'tools' ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{strings.tools.title}</Text>
            <Text style={styles.sectionSubtitle}>{strings.tools.subtitle}</Text>
            {/* Three option screens, one tab. A tab bar with nine entries stops
                being scannable, and these three are one visit: the daily habit,
                the chart behind it and the wallet that pays for the consult. */}
            <View style={styles.segments}>
              {TOOLS.map((entry) => (
                <Pressable
                  key={entry.key}
                  style={[styles.segment, tool === entry.key && styles.segmentActive]}
                  onPress={() => setTool(entry.key)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: tool === entry.key }}
                >
                  <Text
                    style={[styles.segmentText, tool === entry.key && styles.segmentTextActive]}
                  >
                    {entry.label}
                  </Text>
                </Pressable>
              ))}
            </View>
            <View style={{ marginTop: space.md }}>
              {tool === 'kundli' ? (
                <KundliScreen />
              ) : tool === 'wallet' ? (
                <WalletScreen onSignIn={() => setTab('account')} />
              ) : (
                <HoroscopeScreen />
              )}
            </View>
          </View>
        ) : tab === 'privacy' ? (
          <View style={styles.section}>
            <PrivacyScreen />
          </View>
        ) : tab === 'account' ? (
          <View style={styles.section}>
            <AccountScreen />
          </View>
        ) : (
          <>
            <View style={styles.hero}>
              <View style={styles.eyebrow}>
                <Text style={styles.eyebrowText}>{strings.heroEyebrow}</Text>
              </View>
              <Text style={styles.heroTitle}>
                {strings.heroTitle}
                <Text style={styles.heroAccent}> {strings.heroAccent}</Text>
              </Text>
              <Text style={styles.heroSubtitle}>{strings.heroSubtitle}</Text>

              <View style={styles.heroStats}>
                <HeroStat value={String(CATEGORY_SEEDS.length)} label={strings.statCategories} />
                <HeroStat value={String(Object.keys(LANGUAGE_LABELS).length)} label={strings.statLanguages} />
                <HeroStat value="2" label={strings.statMarkets} />
              </View>
            </View>

            <View style={styles.section}>
              <AskPanel />
            </View>

            <View style={styles.section}>
              <Text style={styles.sectionTitle}>{strings.categoriesTitle}</Text>
              <Text style={styles.sectionSubtitle}>{strings.categoriesSubtitle}</Text>
              <View style={styles.catGrid}>
                {CATEGORY_SEEDS.map((category) => (
                  <View key={category.key} style={styles.catCard}>
                    <Text style={styles.catGlyph}>{category.glyph}</Text>
                    <Text style={styles.catTitle}>{category.title}</Text>
                  </View>
                ))}
              </View>
            </View>

            <View style={styles.section}>
              <Text style={styles.sectionTitle}>{strings.expertsTitle}</Text>
              <Text style={styles.sectionSubtitle}>{strings.expertsSubtitle}</Text>
              <View style={{ marginTop: space.md }}>
                {experts.map((expert, index) => (
                  <View key={expert.id} style={{ marginBottom: space.md }}>
                    <ExpertCard
                      expert={expert}
                      tone={index}
                      availability={availabilityByExpert[expert.id]}
                      estimate={estimateByExpert[expert.id]}
                    />
                    <View style={{ paddingHorizontal: space.md }}>
                      <ShortlistToggle entry={entryFromSeed(expert)} />
                    </View>
                  </View>
                ))}
              </View>
              {/* Said out loud either way. When these came from the API they are
                  real, published, verified profiles; when they came from the seed
                  they are illustrative, and a visitor must not read the second as
                  the first. */}
              <Text style={styles.seedNotice}>
                {expertSource === 'seed' ? strings.seedNotice : strings.directoryNotice}
              </Text>
            </View>

            <View style={styles.trustStrip}>
              <Text style={styles.trustTitle}>{strings.trustTitle}</Text>
              <Text style={styles.trustBody}>{strings.trustBody}</Text>
            </View>

            <Text style={styles.footer}>{strings.footerNote}</Text>
          </>
        )}
      </ScrollView>

      <View style={styles.tabBar}>
        {TABS.map((item) => (
          <Pressable
            key={item.key}
            style={[styles.tab, tab === item.key ? styles.tabActive : null]}
            onPress={() => setTab(item.key)}
            accessibilityRole="button"
            accessibilityState={{ selected: tab === item.key }}
          >
            <Text style={styles.tabGlyph}>{item.glyph}</Text>
            <Text style={[styles.tabLabel, tab === item.key ? styles.tabLabelActive : null]}>
              {item.label}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const TABS: { key: Tab; glyph: string; label: string }[] = [
  { key: 'home', glyph: '⌂', label: strings.tabs.home },
  { key: 'shortlist', glyph: '★', label: strings.tabs.shortlist },
  { key: 'cases', glyph: '▤', label: strings.tabs.cases },
  { key: 'radar', glyph: '◉', label: strings.tabs.radar },
  { key: 'tools', glyph: '✧', label: strings.tabs.tools },
  { key: 'privacy', glyph: '🔒', label: strings.tabs.privacy },
  { key: 'account', glyph: '☺', label: strings.tabs.account },
];

const TOOLS: { key: Tool; label: string }[] = [
  { key: 'horoscope', label: strings.tools.segments.horoscope },
  { key: 'kundli', label: strings.tools.segments.kundli },
  { key: 'wallet', label: strings.tools.segments.wallet },
];

function HeroStat({ value, label }: { value: string; label: string }) {
  return (
    <View>
      <Text style={styles.heroStatValue}>{value}</Text>
      <Text style={styles.heroStatLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.brand950 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingTop: 56,
    paddingBottom: space.md,
    backgroundColor: colors.brand950,
  },
  brandMark: {
    width: 30,
    height: 30,
    borderRadius: radius.md,
    backgroundColor: colors.brand600,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandMarkText: { color: colors.textInverse, fontSize: 15 },
  brandName: { color: colors.textInverse, fontWeight: '700', fontSize: 18, letterSpacing: -0.4 },
  locale: {
    marginLeft: 'auto',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
    borderRadius: radius.full,
    paddingHorizontal: space.md,
    paddingVertical: 4,
  },
  localeText: { color: 'rgba(255,255,255,0.85)', fontSize: 11, fontWeight: '600' },

  content: { backgroundColor: colors.surfaceSubtle, paddingBottom: space.xxl },

  hero: {
    backgroundColor: colors.brand700,
    paddingHorizontal: space.lg,
    paddingTop: space.lg,
    paddingBottom: space.xxl,
    gap: space.md,
  },
  eyebrow: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.3)',
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderRadius: radius.full,
    paddingHorizontal: space.md,
    paddingVertical: 5,
  },
  eyebrowText: { color: colors.textInverse, fontSize: 9, fontWeight: '700', letterSpacing: 0.8 },
  heroTitle: { color: colors.textInverse, fontSize: 27, fontWeight: '700', lineHeight: 33 },
  heroAccent: { color: colors.accent500 },
  heroSubtitle: { color: 'rgba(255,255,255,0.85)', fontSize: 14, lineHeight: 20 },
  heroStats: {
    flexDirection: 'row',
    gap: space.xl,
    marginTop: space.sm,
    paddingTop: space.md,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.2)',
  },
  heroStatValue: { color: colors.textInverse, fontSize: 20, fontWeight: '700' },
  heroStatLabel: { color: 'rgba(255,255,255,0.7)', fontSize: 10, textTransform: 'uppercase' },

  section: { paddingHorizontal: space.lg, paddingTop: space.xl },
  sectionTitle: { fontSize: 20, fontWeight: '700', color: colors.brand950 },
  sectionSubtitle: { fontSize: 13, color: colors.textMuted, marginTop: 2 },

  segments: {
    flexDirection: 'row',
    gap: space.sm,
    marginTop: space.md,
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.full,
    padding: 4,
  },
  segment: {
    flex: 1,
    paddingVertical: space.sm,
    borderRadius: radius.full,
    alignItems: 'center',
  },
  segmentActive: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  segmentText: { fontSize: 12, fontWeight: '600', color: colors.textMuted },
  segmentTextActive: { color: colors.brand700 },

  catGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.md },
  catCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    borderWidth: 1,
    borderColor: colors.brand100,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    paddingHorizontal: space.md,
    paddingVertical: space.md,
    minWidth: '46%',
    flexGrow: 1,
  },
  catGlyph: { fontSize: 18, color: colors.brand700 },
  catTitle: { fontSize: 13, fontWeight: '600', color: colors.brand950, flexShrink: 1 },

  seedNotice: { marginTop: space.sm, fontSize: 10, color: colors.textMuted },

  trustStrip: {
    marginHorizontal: space.lg,
    marginTop: space.xl,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.brandTint,
    borderWidth: 1,
    borderColor: colors.brand100,
    gap: space.xs,
    ...shadow.card,
  },
  trustTitle: { fontSize: 15, fontWeight: '700', color: colors.brand950 },
  trustBody: { fontSize: 12, color: colors.textMuted, lineHeight: 18 },

  footer: {
    marginTop: space.xl,
    paddingHorizontal: space.lg,
    fontSize: 10,
    color: colors.textMuted,
    textAlign: 'center',
  },

  tabBar: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingVertical: space.sm,
    paddingBottom: 24,
  },
  tab: { flex: 1, alignItems: 'center', gap: 2, opacity: 0.55 },
  tabActive: { opacity: 1 },
  tabGlyph: { fontSize: 17, color: colors.brand800 },
  tabLabel: { fontSize: 10, color: colors.textMuted, fontWeight: '600' },
  tabLabelActive: { color: colors.brand700 },
});
