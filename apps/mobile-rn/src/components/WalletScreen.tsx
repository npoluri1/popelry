import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { getSnapshot, hydrate, subscribe } from '../auth/session';
import { formatMinor } from '../pricing';
import { strings } from '../strings';
import { colors, radius, shadow, space } from '../theme';
import { fetchWallet, topUp, type Transaction, type Wallet } from '../wallet';

/**
 * Wallet — option 8 of the AstroTalk map: balance, recharge, history.
 *
 * Three states the screen keeps apart on purpose. Signed out, it says the wallet
 * belongs to the account and offers the way in, because rendering a zero balance
 * to a visitor who has no account is a number that means nothing. Signed in, the
 * balance comes from the server on every read — a client-side balance is a
 * balance that can disagree with the ledger. And a failed load says so rather
 * than showing an old number as if it were current.
 *
 * `clientReference` is the idempotency key the backend requires: one per user
 * intent, generated when the button is pressed and rotated only once the credit
 * lands, so a double tap retries the same intent instead of charging twice.
 */
const PRESETS_MINOR = [1000, 5000, 10000] as const;

const newReference = (): string =>
  `w-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

export function WalletScreen({ onSignIn }: { onSignIn?: () => void }) {
  const t = strings.tools.wallet;
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const signedIn = snapshot.status === 'signed-in';

  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [transactions, setTransactions] = useState<readonly Transaction[]>([]);
  const [amountMinor, setAmountMinor] = useState<number>(PRESETS_MINOR[0]);
  const [reference, setReference] = useState<string>(newReference);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await fetchWallet();
    setLoading(false);
    if (!result.authorized) {
      setWallet(null);
      setTransactions([]);
      return;
    }
    setWallet(result.wallet);
    setTransactions(result.transactions);
    if (result.wallet === null) setError(t.failed);
  }, [t.failed]);

  useEffect(() => {
    void hydrate();
  }, []);

  useEffect(() => {
    if (!signedIn) {
      setWallet(null);
      setTransactions([]);
      setError(null);
      setNotice(null);
      return;
    }
    void load();
  }, [signedIn, load]);

  const recharge = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await topUp(amountMinor, reference);
    setBusy(false);
    if (!result.ok) {
      setError(result.message === null ? t.topupFailed : t.topupFailedMessage + result.message);
      return;
    }
    // The credit landed: this reference is spent, the next intent gets a new one.
    setReference(newReference());
    if (result.wallet !== null) setWallet(result.wallet);
    setNotice(t.topupDone);
    await load();
  };

  if (!signedIn) {
    return (
      <View style={styles.card}>
        <Text style={styles.title}>{t.title}</Text>
        <Text style={styles.subtitle}>{t.signedOut}</Text>
        <Pressable
          style={styles.cta}
          onPress={() => onSignIn?.()}
          disabled={onSignIn === undefined}
          accessibilityRole="button"
        >
          <Text style={styles.ctaText}>{t.signInCta}</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.card}>
      <Text style={styles.title}>{t.title}</Text>
      <Text style={styles.subtitle}>{t.subtitle}</Text>

      <View style={styles.balance}>
        <Text style={styles.balanceLabel}>{t.balance}</Text>
        <Text style={styles.balanceValue}>
          {wallet === null ? '—' : formatMinor(wallet.balanceMinor, wallet.currency)}
        </Text>
        <Text style={styles.balanceNote}>{t.signupCreditNote}</Text>
      </View>

      {loading && wallet === null ? <ActivityIndicator color={colors.brand600} /> : null}
      {error !== null ? (
        <Text style={styles.error} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      {notice !== null ? (
        <Text style={styles.notice} accessibilityLiveRegion="polite">
          {notice}
        </Text>
      ) : null}

      <Text style={styles.groupLabel}>{t.topupHint}</Text>
      <View style={styles.presets}>
        {PRESETS_MINOR.map((preset) => (
          <Pressable
            key={preset}
            style={[styles.preset, amountMinor === preset && styles.presetActive]}
            onPress={() => setAmountMinor(preset)}
            accessibilityRole="button"
            accessibilityState={{ selected: amountMinor === preset }}
          >
            <Text style={[styles.presetText, amountMinor === preset && styles.presetTextActive]}>
              {formatMinor(preset, wallet?.currency ?? 'INR')}
            </Text>
          </Pressable>
        ))}
      </View>

      <Pressable
        style={[styles.cta, busy && styles.ctaBusy]}
        onPress={() => void recharge()}
        disabled={busy}
        accessibilityRole="button"
      >
        {busy ? (
          <ActivityIndicator color={colors.textInverse} />
        ) : (
          <Text style={styles.ctaText}>
            {t.topupCta} {formatMinor(amountMinor, wallet?.currency ?? 'INR')}
          </Text>
        )}
      </Pressable>
      <Text style={styles.notice}>{t.demoNotice}</Text>

      <Text style={styles.groupLabel}>{t.history}</Text>
      {transactions.length === 0 ? (
        <Text style={styles.subtitle}>{t.noTransactions}</Text>
      ) : (
        <View style={styles.history}>
          {transactions.map((transaction) => (
            <View key={transaction.id} style={styles.transaction}>
              <View style={styles.transactionMain}>
                <Text style={styles.transactionType}>
                  {t.types[transaction.type as keyof typeof t.types] ?? t.types.ADJUSTMENT}
                </Text>
                <Text style={styles.transactionWhen}>{transaction.createdAt.slice(0, 10)}</Text>
              </View>
              <Text
                style={[
                  styles.transactionAmount,
                  transaction.amountMinor < 0 && styles.transactionNegative,
                ]}
              >
                {transaction.amountMinor > 0 ? '+' : ''}
                {formatMinor(transaction.amountMinor, transaction.currency)}
              </Text>
            </View>
          ))}
        </View>
      )}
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
  balance: {
    backgroundColor: colors.brandTint,
    borderRadius: radius.lg,
    padding: space.lg,
    gap: 2,
  },
  balanceLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.brand700,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  balanceValue: { fontSize: 30, fontWeight: '700', color: colors.brand950 },
  balanceNote: { fontSize: 11, color: colors.textMuted },
  groupLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  presets: { flexDirection: 'row', gap: space.sm },
  preset: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.full,
    paddingVertical: space.sm,
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
  },
  presetActive: { borderColor: colors.brand600, backgroundColor: colors.brand600 },
  presetText: { fontSize: 13, fontWeight: '600', color: colors.textMuted },
  presetTextActive: { color: colors.textInverse },
  cta: {
    backgroundColor: colors.brand600,
    borderRadius: radius.full,
    paddingVertical: space.md,
    alignItems: 'center',
    ...shadow.raised,
  },
  ctaBusy: { backgroundColor: colors.brand700 },
  ctaText: { color: colors.textInverse, fontWeight: '700', fontSize: 14 },
  error: { fontSize: 13, color: colors.danger700 },
  notice: { fontSize: 11, color: colors.textMuted },
  history: { gap: space.sm },
  transaction: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: space.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingBottom: space.sm,
  },
  transactionMain: { gap: 2 },
  transactionType: { fontSize: 13, fontWeight: '600', color: colors.text },
  transactionWhen: { fontSize: 11, color: colors.textMuted },
  transactionAmount: { fontSize: 14, fontWeight: '700', color: colors.success600 },
  transactionNegative: { color: colors.danger600 },
});
