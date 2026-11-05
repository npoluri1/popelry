import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';

import { SignupForm } from '@/components/auth/signup-form';
import { routing, type Locale } from '@/i18n/routing';

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: Locale }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'auth' });
  return {
    title: `${t('createAccount')} — popelry`,
    robots: { index: false, follow: true },
    other: { 'x-locale': locale },
  };
}

/** Customer sign-up. Registration issues a session immediately — no "confirm your email" limbo. */
export default async function SignupPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('auth');

  return (
    <main className="page container auth-page">
      <h1>{t('createAccount')}</h1>
      <p className="lede">{t('signupSubtitle')}</p>
      <SignupForm />
    </main>
  );
}
