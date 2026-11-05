import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import {
  privacyEnabled,
  requestAccountErasure,
  requestDataExport,
  PrivacyError,
} from '../privacy';
import { strings } from '../strings';
import { colors, radius, shadow, space } from '../theme';

/**
 * Data-subject controls — Stage 9.
 *
 * ## Why erasure is two-step, inline
 *
 * The original version of this screen used a native `Alert` for confirmation, which on
 * a screen whose whole job is to make an irreversible choice leaves no room to say what
 * is about to happen. The second press here makes the consequence explicit and says what
 * is kept and why, because "your account will be erased" is not the whole truth:
 * financial records survive by law, and open disputes are preserved as evidence.
 *
 * ## Why the disabled state is a real state
 *
 * Export and erasure act on a verified identity. This app has no sign-in yet, so without
 * a configured dev token the calls can only 401. `privacyEnabled()` tells the truth up
 * front instead of offering a button that fails — the same honesty the web app's
 * `devAuthEnabled()` gate applies.
 */
export function PrivacyScreen() {
  const enabled = privacyEnabled();

  const [exporting, setExporting] = useState(false);
  const [erasing, setErasing] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const [exportRequestId, setExportRequestId] = useState<string | null>(null);
  const [eraseResult, setEraseResult] = useState<{ requestId: string; alreadyDone: boolean } | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);

  const runExport = async () => {
    setExporting(true);
    setError(null);
    setExportRequestId(null);
    try {
      const result = await requestDataExport();
      // Only the reference is kept on screen. A full copy of someone's personal data
      // in component state is a second place it lives, and a screenshot away from
      // leaking; the point of an export is to hand the file over, not to render it.
      setExportRequestId(result.requestId);
    } catch (caught) {
      setError(caught instanceof PrivacyError ? caught.message : strings.privacy.exportError);
    } finally {
      setExporting(false);
    }
  };

  const runErase = async () => {
    setErasing(true);
    setError(null);
    try {
      // A stable machine reason, never prose: the backend records this verbatim and
      // never interprets it, so an auditable fixed value beats a translated sentence.
      const result = await requestAccountErasure('MOBILE_APP_REQUEST');
      setConfirming(false);
      setEraseResult({ requestId: result.requestId, alreadyDone: result.alreadyErasured });
    } catch (caught) {
      setError(caught instanceof PrivacyError ? caught.message : strings.privacy.eraseError);
    } finally {
      setErasing(false);
    }
  };

  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>{strings.privacy.title}</Text>
      <Text style={styles.subtitle}>{strings.privacy.subtitle}</Text>

      {!enabled ? (
        <View style={[styles.card, styles.cardDisabled]}>
          <Text style={styles.disabledText}>{strings.privacy.disabledNotice}</Text>
        </View>
      ) : null}

      <View style={styles.card}>
        <Text style={styles.cardTitle}>{strings.privacy.exportTitle}</Text>
        <Text style={styles.cardBody}>{strings.privacy.exportDescription}</Text>

        <Pressable
          style={[styles.button, styles.buttonPrimary, (!enabled || exporting) && styles.buttonOff]}
          onPress={runExport}
          disabled={!enabled || exporting}
          accessibilityRole="button"
        >
          {exporting ? (
            <ActivityIndicator color={colors.textInverse} size="small" />
          ) : (
            <Text style={styles.buttonPrimaryText}>{strings.privacy.exportCta}</Text>
          )}
        </Pressable>

        {exportRequestId ? (
          <Text style={styles.success}>
            {strings.privacy.exportSuccess} {strings.privacy.exportRequestId}: {exportRequestId}
          </Text>
        ) : null}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>{strings.privacy.eraseTitle}</Text>
        <Text style={styles.cardBody}>{strings.privacy.eraseDescription}</Text>

        {/* The warning is always visible, not only inside the confirmation: someone
            reading this to decide whether to erase should not have to press a button
            to learn that financial records are kept. */}
        <Text style={styles.warning}>{strings.privacy.eraseWarning}</Text>

        {eraseResult ? (
          <Text style={styles.success}>
            {eraseResult.alreadyDone ? strings.privacy.eraseAlreadyDone : strings.privacy.eraseSuccess}{' '}
            {strings.privacy.eraseRequestId}: {eraseResult.requestId}
          </Text>
        ) : confirming ? (
          <View style={styles.confirmRow}>
            <Text style={styles.confirmText}>{strings.privacy.eraseConfirm}</Text>
            <View style={styles.confirmButtons}>
              <Pressable
                style={[styles.button, styles.buttonDanger, erasing && styles.buttonOff]}
                onPress={runErase}
                disabled={erasing}
                accessibilityRole="button"
              >
                <Text style={styles.buttonPrimaryText}>
                  {erasing ? strings.privacy.eraseWorking : strings.privacy.eraseConfirmCta}
                </Text>
              </Pressable>
              <Pressable
                style={[styles.button, styles.buttonGhost]}
                onPress={() => setConfirming(false)}
                disabled={erasing}
                accessibilityRole="button"
              >
                <Text style={styles.buttonGhostText}>{strings.privacy.eraseCancel}</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <Pressable
            style={[styles.button, styles.buttonGhost, !enabled && styles.buttonOff]}
            onPress={() => setConfirming(true)}
            disabled={!enabled}
            accessibilityRole="button"
          >
            <Text style={styles.buttonGhostText}>{strings.privacy.eraseCta}</Text>
          </Pressable>
        )}
      </View>

      {error ? (
        <Text style={styles.error} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}

      <Text style={styles.footnote}>{strings.privacy.savedNotice}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.md },
  title: { fontSize: 24, fontWeight: '700', color: colors.brand950 },
  subtitle: { fontSize: 13, color: colors.textMuted, marginTop: -space.sm },

  card: {
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    gap: space.sm,
    ...shadow.card,
  },
  cardDisabled: { backgroundColor: colors.surfaceMuted, borderStyle: 'dashed' },
  cardTitle: { fontSize: 16, fontWeight: '700', color: colors.brand950 },
  cardBody: { fontSize: 13, color: colors.textMuted, lineHeight: 19 },
  disabledText: { fontSize: 13, color: colors.textMuted, lineHeight: 19 },

  warning: { fontSize: 12, color: colors.danger700, lineHeight: 18, fontWeight: '600' },

  button: {
    minHeight: 46,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.lg,
  },
  buttonPrimary: { backgroundColor: colors.brand600 },
  buttonPrimaryText: { color: colors.textInverse, fontWeight: '700', fontSize: 14 },
  buttonDanger: { backgroundColor: colors.danger600 },
  buttonGhost: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  buttonGhostText: { color: colors.brand700, fontWeight: '700', fontSize: 14 },
  buttonOff: { opacity: 0.5 },

  confirmRow: { gap: space.sm, marginTop: space.xs },
  confirmText: { fontSize: 13, color: colors.brand950, fontWeight: '600' },
  confirmButtons: { flexDirection: 'row', gap: space.sm },

  success: { marginTop: space.xs, fontSize: 12, color: colors.success600, fontWeight: '600' },
  error: { fontSize: 13, color: colors.danger700, fontWeight: '600' },
  footnote: { fontSize: 10, color: colors.textMuted },
});
