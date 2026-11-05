import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations, setRequestLocale } from 'next-intl/server';

import { BackendApiError, authedJson } from '@/lib/dev-session';
import { routing, type Locale } from '@/i18n/routing';

export const dynamic = 'force-dynamic';

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: Locale }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'account' });
  return {
    title: `${t('title')} — popelry`,
    robots: { index: false, follow: true },
    other: { 'x-locale': locale },
  };
}

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const pick = (row: Record<string, unknown>, ...keys: string[]): string | null => {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === 'string' && value.length > 0) return value;
  }
  return null;
};

/**
 * The signed-in customer's account: profile, active sessions, and the routes
 * that hold their data. Reads fail soft into a sign-in prompt rather than a
 * 500 — an expired session on a public route is a normal state, not an error
 * page.
 */
export default async function AccountPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('account');

  let profile: Record<string, unknown> | null = null;
  let sessions: Record<string, unknown>[] = [];
  let unavailable = false;

  try {
    const payload = await authedJson('/v1/profile');
    profile = record(record(payload)['data']);
  } catch (error) {
    if (!(error instanceof BackendApiError)) throw error;
    unavailable = error.code === 'BACKEND_UNAVAILABLE';
    if (!unavailable) profile = null;
  }

  if (profile) {
    try {
      const payload = await authedJson('/v1/auth/sessions');
      sessions = Array.isArray(record(payload)['data'])
        ? (record(payload)['data'] as unknown[]).map((row) => record(row))
        : [];
    } catch {
      sessions = [];
    }
  }

  if (unavailable) {
    return (
      <main className="page container auth-page">
        <h1>{t('title')}</h1>
        <p className="form-error">{t('unavailable')}</p>
      </main>
    );
  }

  if (!profile) {
    return (
      <main className="page container auth-page">
        <h1>{t('title')}</h1>
        <p className="form-notice">{t('notSignedIn')}</p>
        <p>
          <Link className="btn btn--primary" href={`/${locale}/login`}>
            {t('signIn')}
          </Link>{' '}
          <Link className="btn btn--ghost" href={`/${locale}/signup`}>
            {t('createAccount')}
          </Link>
        </p>
      </main>
    );
  }

  const email = pick(profile, 'email');
  const phone = pick(profile, 'phone');
  const displayName = pick(profile, 'display_name', 'displayName');
  const country = pick(profile, 'country_code', 'countryCode');
  const language = pick(profile, 'preferred_language', 'preferredLanguage');
  const status = pick(profile, 'status');
  const roles = Array.isArray(profile['roles'])
    ? (profile['roles'] as unknown[]).filter((role): role is string => typeof role === 'string')
    : [];

  return (
    <main className="page container auth-page">
      <h1>{t('title')}</h1>
      <p className="lede">{displayName || email || phone || t('account')}</p>

      <section className="card">
        <h2>{t('profile')}</h2>
        <dl className="result__field">
          {email ? (
            <div>
              <dt>{t('email')}</dt>
              <dd>{email}</dd>
            </div>
          ) : null}
          {phone ? (
            <div>
              <dt>{t('phone')}</dt>
              <dd>{phone}</dd>
            </div>
          ) : null}
          {country ? (
            <div>
              <dt>{t('country')}</dt>
              <dd>{country}</dd>
            </div>
          ) : null}
          {language ? (
            <div>
              <dt>{t('language')}</dt>
              <dd>{language}</dd>
            </div>
          ) : null}
          {status ? (
            <div>
              <dt>{t('status')}</dt>
              <dd>{status}</dd>
            </div>
          ) : null}
          {roles.length > 0 ? (
            <div>
              <dt>{t('roles')}</dt>
              <dd>{roles.join(', ')}</dd>
            </div>
          ) : null}
        </dl>
        <p className="auth-alt">
          <Link href={`/${locale}/wallet`}>{t('walletLink')}</Link>
          {' · '}
          <Link href={`/${locale}/bookings`}>{t('bookingsLink')}</Link>
        </p>
      </section>

      {sessions.length > 0 ? (
        <section className="card">
          <h2>{t('sessions')}</h2>
          <ul className="session-list">
            {sessions.map((session, index) => {
              const issued = pick(session, 'issued_at', 'issuedAt');
              const agent = pick(session, 'user_agent', 'userAgent');
              const current = session['current'] === true;
              return (
                <li key={issued ?? String(index)} className="session-list__item">
                  <span>
                    {current ? <strong>{t('currentSession')}</strong> : t('otherSession')}
                    {agent ? ` — ${agent.slice(0, 60)}` : ''}
                  </span>
                  {issued ? <span className="session-list__time">{issued.slice(0, 19).replace('T', ' ')}</span> : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </main>
  );
}
