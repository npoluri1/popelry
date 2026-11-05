'use client';

import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import { useAuth } from './auth-provider';
import { asLocale } from '@/i18n/routing';

interface Application {
  id: string;
  company_name?: string;
  contact_name?: string;
  email?: string;
  phone?: string | null;
  category_key?: string | null;
  team_size?: string | null;
  message?: string | null;
  status?: string;
}

const asString = (value: unknown): string => (typeof value === 'string' ? value : '');

/**
 * Business signup funnel (Stage 10, F5).
 *
 * One screen because the payload is one screen's worth of data; the backend
 * upserts, so autosaving on blur and re-submitting both converge on the same
 * single row. Reads progress on mount so a returning applicant resumes.
 */
export function BusinessSignup() {
  const t = useTranslations('businessSignup');
  const locale = asLocale(useLocale());
  const { user, loading } = useAuth();

  const [companyName, setCompanyName] = useState('');
  const [contactName, setContactName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [categoryKey, setCategoryKey] = useState('');
  const [teamSize, setTeamSize] = useState('');
  const [message, setMessage] = useState('');
  const [saved, setSaved] = useState<Application | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (loading || !user || loaded) return;
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch('/api/onboarding/business', { cache: 'no-store' });
        if (response.ok) {
          const payload = (await response.json()) as { data?: Application | null };
          const application = payload.data ?? null;
          if (!cancelled && application && application.id) {
            setSaved(application);
            setCompanyName(asString(application.company_name));
            setContactName(asString(application.contact_name));
            setEmail(asString(application.email));
            setPhone(asString(application.phone));
            setCategoryKey(asString(application.category_key));
            setTeamSize(asString(application.team_size));
            setMessage(asString(application.message));
          }
        }
      } catch {
        // Resume is a convenience; a failed read just leaves the form blank.
      } finally {
        if (!cancelled) setLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loading, user, loaded]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/onboarding/business', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          company_name: companyName.trim(),
          contact_name: contactName.trim(),
          email: email.trim(),
          phone: phone.trim() || null,
          category_key: categoryKey || null,
          team_size: teamSize || null,
          message: message.trim() || null,
        }),
      });
      const payload = (await response.json().catch(() => null)) as {
        data?: Application;
        error?: { message?: string };
      } | null;
      if (!response.ok || !payload?.data) {
        setError(payload?.error?.message || t('saveError'));
        return;
      }
      setSaved(payload.data);
    } catch {
      setError(t('saveError'));
    } finally {
      setBusy(false);
    }
  };

  if (loading) return null;

  if (!user) {
    return (
      <div className="card auth-card">
        <p className="form-notice">{t('needSignIn')}</p>
        <p className="auth-alt">
          <Link className="btn btn--primary" href={`/${locale}/login`}>
            {t('signIn')}
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div className="card auth-card">
      <form onSubmit={submit} className="auth-form">
        <p className="field">
          <label htmlFor="biz-company">{t('companyName')}</label>
          <input
            id="biz-company"
            name="company_name"
            required
            maxLength={120}
            value={companyName}
            onChange={(event) => setCompanyName(event.target.value)}
          />
        </p>
        <p className="field">
          <label htmlFor="biz-contact">{t('contactName')}</label>
          <input
            id="biz-contact"
            name="contact_name"
            required
            maxLength={120}
            autoComplete="name"
            value={contactName}
            onChange={(event) => setContactName(event.target.value)}
          />
        </p>
        <p className="field">
          <label htmlFor="biz-email">{t('email')}</label>
          <input
            id="biz-email"
            name="email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </p>
        <p className="field">
          <label htmlFor="biz-phone">{t('phone')}</label>
          <input
            id="biz-phone"
            name="phone"
            type="tel"
            autoComplete="tel-national"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
          />
        </p>
        <p className="field">
          <label htmlFor="biz-category">{t('category')}</label>
          <select
            id="biz-category"
            value={categoryKey}
            onChange={(event) => setCategoryKey(event.target.value)}
          >
            <option value="">{t('categoryPlaceholder')}</option>
            <option value="AI_TECHNOLOGY">AI &amp; Technology</option>
            <option value="CAREER_EDUCATION">Career &amp; Education</option>
            <option value="HEALTH_WELLNESS">Health &amp; Wellness</option>
            <option value="HOME_SERVICES">Home Services</option>
            <option value="AUTO">Auto</option>
          </select>
        </p>
        <p className="field">
          <label htmlFor="biz-team">{t('teamSize')}</label>
          <select
            id="biz-team"
            value={teamSize}
            onChange={(event) => setTeamSize(event.target.value)}
          >
            <option value="">{t('teamSizePlaceholder')}</option>
            <option value="1-10">1-10</option>
            <option value="11-50">11-50</option>
            <option value="51-200">51-200</option>
            <option value="201+">201+</option>
          </select>
        </p>
        <p className="field">
          <label htmlFor="biz-message">{t('message')}</label>
          <textarea
            id="biz-message"
            name="message"
            rows={4}
            maxLength={2000}
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            placeholder={t('messageHint')}
          />
        </p>

        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        {saved && !error ? (
          <p className="form-notice" role="status">
            {t('saved')} <strong>{saved.status}</strong>
          </p>
        ) : null}

        <button className="btn btn--primary" type="submit" disabled={busy}>
          {busy ? t('submitting') : t('submit')}
        </button>
      </form>
    </div>
  );
}
