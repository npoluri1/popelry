import { useEffect, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { AuthError } from '../auth/api';
import {
  getSnapshot,
  hydrate,
  loadProfile,
  signOut,
  subscribe,
} from '../auth/session';
import { AuthScreen } from './AuthScreen';
import { strings } from '../strings';
import { colors, radius, shadow, space } from '../theme';

/**
 * The account surface — items S9 (sign-in) and S6 parity (profile + sign-out).
 *
 * It is one screen with two states rather than a route each: this app has no
 * navigation stack, and a user who has just signed in should not land somewhere
 * they have to navigate back from. `useSyncExternalStore` over the session store
 * is what makes the swap automatic — sign-in, sign-out and a refused refresh all
 * change the snapshot, and this component follows it.
 *
 * Hydration runs once here rather than in `App`: the first thing the account
 * surface needs to know is whether the previous run left a session behind, and
 * putting the read next to the thing that consumes it keeps `App` free of auth
 * sequencing it does not otherwise care about.
 */
export function AccountScreen() {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const [signingOut, setSigningOut] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  useEffect(() => {
    // Once per launch: adopt whatever the previous run left in storage before
    // the first render that can act on it.
    void hydrate();
  }, []);

  useEffect(() => {
    if (!snapshot.ready) return;
    if (snapshot.status !== 'signed-in' || snapshot.profile !== null) return;
    let cancelled = false;
    void (async () => {
      try {
        await loadProfile();
      } catch (caught) {
        if (!cancelled) {
          setProfileError(
            caught instanceof AuthError ? caught.message : strings.auth.profileFailed,
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [snapshot.ready, snapshot.status, snapshot.profile]);

  if (!snapshot.ready) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.brand600} />
      </View>
    );
  }

  if (snapshot.status !== 'signed-in') {
    return <AuthScreen />;
  }

  const profile = snapshot.profile;
  const identity =
    profile?.displayName ??
    profile?.email ??
    profile?.phone ??
    snapshot.session?.userId ??
    '';

  const runSignOut = async (): Promise<void> => {
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.title}>{strings.auth.accountTitle}</Text>
      <Text style={styles.subtitle}>{strings.auth.accountSubtitle}</Text>

      <View style={styles.identity}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{identity.slice(0, 1).toUpperCase()}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.signedInAs}>{strings.auth.signedInAs}</Text>
          <Text style={styles.identityText} numberOfLines={1}>
            {identity}
          </Text>
        </View>
      </View>

      {profileError !== null ? <Text style={styles.error}>{profileError}</Text> : null}

      <View style={styles.rows}>
        <Row label={strings.auth.emailLabel} value={profile?.email ?? strings.none} />
        <Row label={strings.auth.phoneLabel} value={profile?.phone ?? strings.none} />
        <Row
          label={strings.auth.roles}
          value={
            snapshot.session !== null && snapshot.session.roles.length > 0
              ? snapshot.session.roles.join(', ')
              : strings.none
          }
        />
        <Row label={strings.auth.statusLabel} value={profile?.status ?? strings.none} />
        <Row
          label={strings.auth.languageLabel}
          value={profile?.preferredLanguage ?? strings.none}
        />
      </View>

      <Text style={styles.hint}>{strings.auth.sessionNotice}</Text>

      <Pressable
        style={[styles.signOut, signingOut ? styles.signOutBusy : null]}
        onPress={runSignOut}
        disabled={signingOut}
        accessibilityRole="button"
      >
        {signingOut ? <ActivityIndicator color={colors.danger700} /> : null}
        <Text style={styles.signOutText}>
          {signingOut ? strings.auth.signOutWorking : strings.auth.signOut}
        </Text>
      </Pressable>
    </View>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { paddingVertical: space.xxl, alignItems: 'center' },

  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: space.lg,
    gap: space.md,
    ...shadow.card,
  },
  title: { fontSize: 20, fontWeight: '700', color: colors.brand950 },
  subtitle: { fontSize: 13, color: colors.textMuted, lineHeight: 19 },

  identity: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: radius.full,
    backgroundColor: colors.brand600,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: colors.textInverse, fontSize: 19, fontWeight: '700' },
  signedInAs: { fontSize: 11, color: colors.textMuted, textTransform: 'uppercase' },
  identityText: { fontSize: 16, fontWeight: '600', color: colors.brand950 },

  rows: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    backgroundColor: colors.surfaceSubtle,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: space.md,
    padding: space.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  rowLabel: { fontSize: 12, color: colors.textMuted },
  rowValue: { fontSize: 13, fontWeight: '600', color: colors.text, flexShrink: 1, textAlign: 'right' },

  hint: { fontSize: 11, color: colors.textMuted },
  error: { fontSize: 12, color: colors.danger700 },

  signOut: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    borderWidth: 1.5,
    borderColor: colors.danger600,
    borderRadius: radius.full,
    paddingVertical: space.md,
  },
  signOutBusy: { opacity: 0.7 },
  signOutText: { color: colors.danger700, fontWeight: '700', fontSize: 14 },
});
