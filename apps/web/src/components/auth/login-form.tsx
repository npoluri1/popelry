'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import { AuthError, loginOrChallenge, messageKeyOf, requestOtp, verifyMfa, verifyOtp } from '@/lib/auth-client';
import { asLocale } from '@/i18n/routing';
import { useAuth } from './auth-provider';

type Step = 'password' | 'otp' | 'otp-code' | 'mfa';

/**
 * Sign-in: password tab, phone-OTP tab, and the MFA step-up the backend can
 * demand in the middle of a password login.
 *
 * The MFA token from the 401 lives only in this component's state: it is
 * single-use, five minutes old, and must not survive a reload. The OTP resend
 * countdown comes from the backend's own `resend_after`, so the button's timer
 * and the server's rate limit cannot disagree.
 */
export function LoginForm() {
  const t = useTranslations('auth');
  const locale = asLocale(useLocale());
  const router = useRouter();
  const { signIn, reload } = useAuth();

  const [step, setStep] = useState<Step>('password');
  const [countryCode, setCountryCode] = useState('IN');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [mfaToken, setMfaToken] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = setInterval(() => setResendIn((seconds) => Math.max(0, seconds - 1)), 1000);
    return () => clearInterval(timer);
  }, [resendIn]);

  const failed = (cause: unknown, fallback: string) => {
    if (cause instanceof AuthError) {
      const key = messageKeyOf(cause);
      setError(key ? `${cause.message}` : cause.message || fallback);
      return;
    }
    setError(fallback);
  };

  const finish = async () => {
    // The server may have just rotated cookies; re-read the profile so the
    // header updates without waiting for the next full page load.
    await reload();
    router.push(`/${locale}`);
    router.refresh();
  };

  const submitPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const outcome = await loginOrChallenge(identifier.trim(), password, countryCode);
      if (outcome.kind === 'mfa-required') {
        setMfaToken(outcome.mfaToken);
        setStep('mfa');
        setNotice(t('mfaPrompt'));
      } else {
        signIn(outcome.user);
        await finish();
      }
    } catch (cause) {
      failed(cause, t('errorGeneric'));
    } finally {
      setBusy(false);
    }
  };

  const sendOtp = async () => {
    setBusy(true);
    setError(null);
    try {
      const { resendAfter } = await requestOtp(phone.trim(), countryCode);
      setStep('otp-code');
      setNotice(t('otpSent'));
      setResendIn(Math.max(1, Math.trunc(resendAfter)));
    } catch (cause) {
      failed(cause, t('errorGeneric'));
    } finally {
      setBusy(false);
    }
  };

  const submitOtpRequest = async (event: React.FormEvent) => {
    event.preventDefault();
    await sendOtp();
  };

  const submitOtp = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const user = await verifyOtp(phone.trim(), otp.trim(), countryCode);
      signIn(user);
      await finish();
    } catch (cause) {
      failed(cause, t('otpInvalid'));
    } finally {
      setBusy(false);
    }
  };

  const submitMfa = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const user = await verifyMfa(mfaToken, mfaCode.trim());
      signIn(user);
      await finish();
    } catch (cause) {
      failed(cause, t('mfaInvalid'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card auth-card">
      <div className="auth-tabs" role="tablist" aria-label={t('title')}>
        <button
          type="button"
          role="tab"
          aria-selected={step === 'password' || step === 'mfa'}
          className={`auth-tabs__tab${step === 'password' || step === 'mfa' ? ' auth-tabs__tab--active' : ''}`}
          onClick={() => {
            setStep('password');
            setError(null);
            setNotice(null);
          }}
        >
          {t('tabPassword')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={step === 'otp' || step === 'otp-code'}
          className={`auth-tabs__tab${step === 'otp' || step === 'otp-code' ? ' auth-tabs__tab--active' : ''}`}
          onClick={() => {
            setStep('otp');
            setError(null);
            setNotice(null);
          }}
        >
          {t('tabOtp')}
        </button>
      </div>

      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      {notice && !error ? (
        <p className="form-notice" role="status">
          {notice}
        </p>
      ) : null}

      {step === 'password' ? (
        <form onSubmit={submitPassword} className="auth-form">
          <p className="field">
            <label htmlFor="login-country">{t('country')}</label>
            <select
              id="login-country"
              value={countryCode}
              onChange={(event) => setCountryCode(event.target.value)}
            >
              <option value="IN">+91 (India)</option>
              <option value="SG">+65 (Singapore)</option>
            </select>
          </p>
          <p className="field">
            <label htmlFor="login-identifier">{t('identifier')}</label>
            <input
              id="login-identifier"
              name="identifier"
              type="text"
              autoComplete="username"
              required
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
              placeholder={t('identifierHint')}
            />
          </p>
          <p className="field">
            <label htmlFor="login-password">{t('password')}</label>
            <input
              id="login-password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </p>
          <button className="btn btn--primary" type="submit" disabled={busy}>
            {busy ? t('submitting') : t('signIn')}
          </button>
        </form>
      ) : null}

      {step === 'mfa' ? (
        <form onSubmit={submitMfa} className="auth-form">
          <p className="field">
            <label htmlFor="mfa-code">{t('mfaCode')}</label>
            <input
              id="mfa-code"
              name="mfa-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              value={mfaCode}
              onChange={(event) => setMfaCode(event.target.value)}
              placeholder={t('mfaCodeHint')}
            />
            <span className="field__hint">{t('mfaHint')}</span>
          </p>
          <button className="btn btn--primary" type="submit" disabled={busy}>
            {busy ? t('submitting') : t('mfaSubmit')}
          </button>
        </form>
      ) : null}

      {step === 'otp' ? (
        <form onSubmit={submitOtpRequest} className="auth-form">
          <p className="field">
            <label htmlFor="otp-country">{t('country')}</label>
            <select
              id="otp-country"
              value={countryCode}
              onChange={(event) => setCountryCode(event.target.value)}
            >
              <option value="IN">+91 (India)</option>
              <option value="SG">+65 (Singapore)</option>
            </select>
          </p>
          <p className="field">
            <label htmlFor="otp-phone">{t('phone')}</label>
            <input
              id="otp-phone"
              name="phone"
              type="tel"
              autoComplete="tel-national"
              required
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder={t('phoneHint')}
            />
            <span className="field__hint">{t('otpHint')}</span>
          </p>
          <button className="btn btn--primary" type="submit" disabled={busy}>
            {busy ? t('submitting') : t('otpSend')}
          </button>
        </form>
      ) : null}

      {step === 'otp-code' ? (
        <form onSubmit={submitOtp} className="auth-form">
          <p className="field">
            <label htmlFor="otp-code">{t('otpCode')}</label>
            <input
              id="otp-code"
              name="otp-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              value={otp}
              onChange={(event) => setOtp(event.target.value)}
              placeholder={t('otpCodeHint')}
            />
            <span className="field__hint">{t('otpSentTo', { phone })}</span>
          </p>
          <button className="btn btn--primary" type="submit" disabled={busy}>
            {busy ? t('submitting') : t('otpVerify')}
          </button>
          <button
            type="button"
            className="btn btn--ghost"
            disabled={resendIn > 0}
            onClick={() => void sendOtp()}
          >
            {resendIn > 0 ? t('otpResendIn', { seconds: resendIn }) : t('otpResend')}
          </button>
        </form>
      ) : null}

      <p className="auth-alt">
        {t('noAccount')} <Link href={`/${locale}/signup`}>{t('createAccount')}</Link>
      </p>
      <p className="auth-alt">
        {t('businessAlt')} <Link href={`/${locale}/signup/business`}>{t('businessLink')}</Link>
      </p>
    </div>
  );
}
