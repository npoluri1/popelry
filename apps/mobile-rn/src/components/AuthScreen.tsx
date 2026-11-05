import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import {
  AuthError,
  loginOrChallenge,
  register,
  requestOtp,
  verifyMfa,
  verifyOtp,
  type AuthSession,
} from '../auth/api';
import { loadProfile, signIn } from '../auth/session';
import { COUNTRY_CODE } from '../config';
import { strings } from '../strings';
import { colors, radius, shadow, space } from '../theme';

/**
 * Sign-in, sign-up, phone-OTP and the MFA step-up — item S9.
 *
 * Four surfaces over one contract, and the contract is the backend's: a password
 * sign-in that comes back `MFA_REQUIRED` moves to the code step rather than
 * failing, an OTP sign-in is request-then-verify, and registration returns a
 * session immediately so there is no "confirm your email" dead end.
 *
 * The error line shows the backend's message and its stable code. The code is
 * the part that matters (`F1`): the prose is a fallback, the code is what a
 * localised build will eventually resolve through `message_key`.
 *
 * Nothing here stores a password or a code beyond the field it is typed into,
 * and a successful sign-in writes the session to the store, which persists it —
 * the screen does not keep a copy.
 */

type Step = 'signin' | 'signup' | 'otp' | 'otpVerify' | 'mfa';

export function AuthScreen({ onSignedIn }: { onSignedIn?: () => void }) {
  const [view, setView] = useState<Step>('signin');

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [bio, setBio] = useState('');
  const [interests, setInterests] = useState('');
  const [code, setCode] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = setInterval(() => setResendIn((seconds) => (seconds <= 1 ? 0 : seconds - 1)), 1000);
    return () => clearInterval(timer);
  }, [resendIn > 0]);

  const fail = (caught: unknown, fallback: string): void => {
    if (caught instanceof AuthError) {
      setError(caught.message);
      setErrorCode(caught.messageKey ?? caught.code);
    } else {
      setError(fallback);
      setErrorCode(null);
    }
  };

  const succeeded = async (session: AuthSession): Promise<void> => {
    signIn(session);
    // The profile is a second, optional call: a signed-in screen without a
    // loaded profile is still signed in, so a failure must not undo it.
    try {
      await loadProfile();
    } catch {
      // Rendered by the account surface as "details could not be loaded".
    }
    onSignedIn?.();
  };

  const runPasswordSignIn = async (): Promise<void> => {
    if (identifier.trim().length === 0 || password.length === 0) {
      setError(strings.auth.fillEveryField);
      setErrorCode(null);
      return;
    }
    setBusy(true);
    setError(null);
    setErrorCode(null);
    try {
      const outcome = await loginOrChallenge(identifier.trim(), password, COUNTRY_CODE);
      if (outcome.kind === 'mfa-required') {
        setMfaToken(outcome.mfaToken);
        setCode('');
        setView('mfa');
      } else {
        await succeeded(outcome.session);
      }
    } catch (caught) {
      fail(caught, strings.auth.signInCta);
    } finally {
      setBusy(false);
    }
  };

  const runSignUp = async (): Promise<void> => {
    if (email.trim().length === 0 || phone.trim().length === 0 || password.length < 8) {
      setError(strings.auth.fillEveryField);
      setErrorCode(null);
      return;
    }
    setBusy(true);
    setError(null);
    setErrorCode(null);
    try {
      const session = await register({
        email: email.trim(),
        phone: phone.trim(),
        password,
        preferredLanguage: 'en',
        countryCode: COUNTRY_CODE,
        // Optional profile fields; the backend trims, de-duplicates and caps them.
        bio: bio.trim() || undefined,
        interests: interests.trim()
          ? interests
              .split(',')
              .map((tag) => tag.trim())
              .filter(Boolean)
          : undefined,
      });
      await succeeded(session);
    } catch (caught) {
      fail(caught, strings.auth.signUpCta);
    } finally {
      setBusy(false);
    }
  };

  const runSendCode = async (): Promise<void> => {
    if (phone.trim().length === 0) {
      setError(strings.auth.fillEveryField);
      setErrorCode(null);
      return;
    }
    setBusy(true);
    setError(null);
    setErrorCode(null);
    try {
      const result = await requestOtp(phone.trim(), COUNTRY_CODE);
      setResendIn(result.resendAfter);
      setCode('');
      setView('otpVerify');
    } catch (caught) {
      fail(caught, strings.auth.sendCode);
    } finally {
      setBusy(false);
    }
  };

  const runVerifyCode = async (): Promise<void> => {
    if (code.trim().length !== 6) {
      setError(strings.auth.badCode);
      setErrorCode(null);
      return;
    }
    setBusy(true);
    setError(null);
    setErrorCode(null);
    try {
      const session = await verifyOtp(phone.trim(), code.trim(), COUNTRY_CODE);
      await succeeded(session);
    } catch (caught) {
      fail(caught, strings.auth.verifyCta);
    } finally {
      setBusy(false);
    }
  };

  const runVerifyMfa = async (): Promise<void> => {
    if (mfaToken === null || code.trim().length === 0) {
      setError(strings.auth.badCode);
      setErrorCode(null);
      return;
    }
    setBusy(true);
    setError(null);
    setErrorCode(null);
    try {
      const session = await verifyMfa(mfaToken, code.trim());
      await succeeded(session);
    } catch (caught) {
      fail(caught, strings.auth.mfaCta);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.title}>
        {view === 'signup' ? strings.auth.signUpTab : strings.auth.guestTitle}
      </Text>
      <Text style={styles.subtitle}>{strings.auth.guestSubtitle}</Text>

      <View style={styles.tabs}>
        {(['signin', 'signup'] as const).map((tab) => (
          <Pressable
            key={tab}
            style={[styles.tab, (view === tab || (tab === 'signin' && view !== 'signup')) ? styles.tabActive : null]}
            onPress={() => {
              setView(tab);
              setError(null);
              setErrorCode(null);
            }}
            accessibilityRole="tab"
            accessibilityState={{ selected: view === tab }}
          >
            <Text style={styles.tabText}>
              {tab === 'signin' ? strings.auth.signInTab : strings.auth.signUpTab}
            </Text>
          </Pressable>
        ))}
      </View>

      {view === 'signin' ? (
        <View style={styles.form}>
          <Field
            label={strings.auth.identifierLabel}
            placeholder={strings.auth.identifierPlaceholder}
            value={identifier}
            onChangeText={setIdentifier}
            autoCapitalize="none"
            keyboardType="email-address"
          />
          <Field
            label={strings.auth.passwordLabel}
            placeholder={strings.auth.passwordPlaceholder}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
          />
          <Cta label={busy ? strings.auth.signingIn : strings.auth.signInCta} busy={busy} onPress={runPasswordSignIn} />
          <Pressable onPress={() => { setView('otp'); setError(null); }} accessibilityRole="button">
            <Text style={styles.link}>{strings.auth.useCode}</Text>
          </Pressable>
        </View>
      ) : null}

      {view === 'signup' ? (
        <View style={styles.form}>
          <Field
            label={strings.auth.emailLabel}
            placeholder={strings.auth.emailPlaceholder}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
          />
          <Field
            label={strings.auth.phoneLabel}
            placeholder={strings.auth.phonePlaceholder}
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
          />
          <Field
            label={strings.auth.passwordLabel}
            placeholder={strings.auth.passwordPlaceholder}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
          />
          <Field
            label={strings.auth.bioLabel}
            placeholder={strings.auth.bioPlaceholder}
            value={bio}
            onChangeText={setBio}
            multiline
          />
          <Field
            label={strings.auth.interestsLabel}
            placeholder={strings.auth.interestsPlaceholder}
            value={interests}
            onChangeText={setInterests}
            autoCapitalize="none"
          />
          <Cta label={busy ? strings.auth.signingUp : strings.auth.signUpCta} busy={busy} onPress={runSignUp} />
          <Text style={styles.hint}>{strings.auth.haveAccount}</Text>
          <Pressable onPress={() => { setView('signin'); setError(null); }} accessibilityRole="button">
            <Text style={styles.link}>{strings.auth.signInTab}</Text>
          </Pressable>
        </View>
      ) : null}

      {view === 'otp' || view === 'otpVerify' ? (
        <View style={styles.form}>
          <Field
            label={strings.auth.phoneLabel}
            placeholder={strings.auth.phonePlaceholder}
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
          />
          {view === 'otpVerify' ? (
            <Field
              label={strings.auth.codeLabel}
              placeholder={strings.auth.codePlaceholder}
              value={code}
              onChangeText={setCode}
              keyboardType="number-pad"
              maxLength={6}
            />
          ) : null}
          <Cta
            label={
              view === 'otpVerify'
                ? busy
                  ? strings.auth.verifying
                  : strings.auth.verifyCta
                : busy
                  ? strings.auth.sendingCode
                  : strings.auth.sendCode
            }
            busy={busy}
            onPress={view === 'otpVerify' ? runVerifyCode : runSendCode}
          />
          {view === 'otpVerify' ? (
            resendIn > 0 ? (
              <Text style={styles.hint}>
                {strings.auth.resendIn} {resendIn}s
              </Text>
            ) : (
              <Pressable onPress={runSendCode} accessibilityRole="button">
                <Text style={styles.link}>{strings.auth.resend}</Text>
              </Pressable>
            )
          ) : null}
          <Pressable
            onPress={() => {
              setView('signin');
              setError(null);
            }}
            accessibilityRole="button"
          >
            <Text style={styles.link}>{strings.auth.usePassword}</Text>
          </Pressable>
        </View>
      ) : null}

      {view === 'mfa' ? (
        <View style={styles.form}>
          <Text style={styles.hint}>{strings.auth.mfaSubtitle}</Text>
          <Field
            label={strings.auth.codeLabel}
            placeholder={strings.auth.codePlaceholder}
            value={code}
            onChangeText={setCode}
            keyboardType="number-pad"
            maxLength={6}
          />
          <Cta label={busy ? strings.auth.working : strings.auth.mfaCta} busy={busy} onPress={runVerifyMfa} />
        </View>
      ) : null}

      {error !== null ? (
        <View style={styles.errorBox}>
          <Text style={styles.error}>{error}</Text>
          {errorCode !== null ? (
            <Text style={styles.errorCode}>
              {strings.errorCode}: {errorCode}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function Field({
  label,
  ...input
}: {
  label: string;
  placeholder: string;
  value: string;
  onChangeText: (value: string) => void;
  autoCapitalize?: 'none' | 'sentences';
  keyboardType?: 'email-address' | 'phone-pad' | 'number-pad' | 'default';
  secureTextEntry?: boolean;
  maxLength?: number;
  multiline?: boolean;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={styles.input}
        placeholderTextColor={colors.textMuted}
        accessibilityLabel={label}
        {...input}
      />
    </View>
  );
}

function Cta({ label, busy, onPress }: { label: string; busy: boolean; onPress: () => void }) {
  return (
    <Pressable
      style={[styles.cta, busy ? styles.ctaBusy : null]}
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
    >
      {busy ? <ActivityIndicator color={colors.textInverse} /> : null}
      <Text style={styles.ctaText}>{label}</Text>
    </Pressable>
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
  title: { fontSize: 20, fontWeight: '700', color: colors.brand950 },
  subtitle: { fontSize: 13, color: colors.textMuted, lineHeight: 19 },

  tabs: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.full,
    padding: 4,
    gap: 4,
  },
  tab: { flex: 1, alignItems: 'center', paddingVertical: space.sm, borderRadius: radius.full },
  tabActive: { backgroundColor: colors.surface, ...shadow.card },
  tabText: { fontSize: 13, fontWeight: '600', color: colors.textMuted },
  // The active tab is the only one that reads as selected: colour does the work,
  // so the state survives a greyscale screenshot and a colour-blind reader.

  form: { gap: space.md },
  field: { gap: 4 },
  label: { fontSize: 12, fontWeight: '600', color: colors.text },
  input: {
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radius.lg,
    padding: space.md,
    minHeight: 46,
    color: colors.text,
    fontSize: 15,
  },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    backgroundColor: colors.brand600,
    borderRadius: radius.full,
    paddingVertical: space.md,
    ...shadow.raised,
  },
  ctaBusy: { backgroundColor: colors.brand700 },
  ctaText: { color: colors.textInverse, fontWeight: '700', fontSize: 15 },
  link: { color: colors.brand700, fontWeight: '600', fontSize: 13, textAlign: 'center' },
  hint: { fontSize: 12, color: colors.textMuted, textAlign: 'center' },
  errorBox: {
    backgroundColor: colors.danger100,
    borderRadius: radius.lg,
    padding: space.md,
    gap: 2,
  },
  error: { color: colors.danger700, fontSize: 13 },
  errorCode: { color: colors.danger600, fontSize: 11 },
});
