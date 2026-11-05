'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { AuthError, messageKeyOf, register } from '@/lib/auth-client';
import { asLocale } from '@/i18n/routing';
import { useAuth } from './auth-provider';

/**
 * Customer sign-up — one screen, one request, straight into a session.
 *
 * No password-strength meter and no client-side rule copy: the backend owns
 * those rules, and a client that disagrees with the server only teaches people
 * that one of them lies. Failures render the server's message, preferring its
 * `message_key` when one came back.
 */
export function SignupForm() {
  const t = useTranslations('auth');
  const locale = asLocale(useLocale());
  const router = useRouter();
  const { signIn, reload } = useAuth();

  const [countryCode, setCountryCode] = useState('IN');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [language, setLanguage] = useState('en');
  const [bio, setBio] = useState('');
  const [interests, setInterests] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const user = await register({
        countryCode,
        email: email.trim(),
        phone: phone.trim(),
        password,
        preferredLanguage: language,
        bio: bio.trim() || undefined,
        // Comma-separated tags; the backend trims, de-duplicates and caps the list.
        interests: interests.trim()
          ? interests
              .split(',')
              .map((tag) => tag.trim())
              .filter(Boolean)
          : undefined,
      });
      signIn(user);
      await reload();
      router.push(`/${locale}`);
      router.refresh();
    } catch (cause) {
      if (cause instanceof AuthError) {
        const key = messageKeyOf(cause);
        setError(key ? cause.message : cause.message || t('errorGeneric'));
      } else {
        setError(t('errorGeneric'));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card auth-card">
      <form onSubmit={submit} className="auth-form">
        <p className="field">
          <label htmlFor="signup-country">{t('country')}</label>
          <select
            id="signup-country"
            value={countryCode}
            onChange={(event) => setCountryCode(event.target.value)}
          >
            <option value="IN">+91 (India)</option>
            <option value="SG">+65 (Singapore)</option>
          </select>
        </p>
        <p className="field">
          <label htmlFor="signup-email">{t('email')}</label>
          <input
            id="signup-email"
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </p>
        <p className="field">
          <label htmlFor="signup-phone">{t('phone')}</label>
          <input
            id="signup-phone"
            name="phone"
            type="tel"
            autoComplete="tel-national"
            required
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder={t('phoneHint')}
          />
        </p>
        <p className="field">
          <label htmlFor="signup-password">{t('password')}</label>
          <input
            id="signup-password"
            name="password"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-describedby="signup-password-hint"
          />
          <span className="field__hint" id="signup-password-hint">
            {t('passwordHint')}
          </span>
        </p>
        <p className="field">
          <label htmlFor="signup-language">{t('preferredLanguage')}</label>
          <select
            id="signup-language"
            value={language}
            onChange={(event) => setLanguage(event.target.value)}
          >
            <option value="en">English</option>
            <option value="hi">हिन्दी</option>
            <option value="ta">தமிழ்</option>
            <option value="te">తెలుగు</option>
            <option value="zh">中文</option>
            <option value="ms">Bahasa Melayu</option>
          </select>
        </p>

        <p className="field">
          <label htmlFor="signup-bio">{t('bio')}</label>
          <textarea
            id="signup-bio"
            name="bio"
            rows={2}
            maxLength={500}
            value={bio}
            onChange={(event) => setBio(event.target.value)}
            aria-describedby="signup-bio-hint"
          />
          <span className="field__hint" id="signup-bio-hint">
            {t('bioHint')}
          </span>
        </p>
        <p className="field">
          <label htmlFor="signup-interests">{t('interests')}</label>
          <input
            id="signup-interests"
            name="interests"
            type="text"
            value={interests}
            onChange={(event) => setInterests(event.target.value)}
            placeholder="Cycling, DIY, Astrology"
            aria-describedby="signup-interests-hint"
          />
          <span className="field__hint" id="signup-interests-hint">
            {t('interestsHint')}
          </span>
        </p>

        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}

        <button className="btn btn--primary" type="submit" disabled={busy}>
          {busy ? t('submitting') : t('createAccount')}
        </button>
      </form>

      <p className="auth-alt">
        {t('haveAccount')} <Link href={`/${locale}/login`}>{t('signIn')}</Link>
      </p>
      <p className="auth-alt">
        {t('expertAlt')} <Link href={`/${locale}/signup/expert`}>{t('expertLink')}</Link>
      </p>
    </div>
  );
}
