import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';

import { LoginForm } from '@/components/auth/login-form';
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
    title: `${t('title')} — popelry`,
    robots: { index: false, follow: true },
    other: { 'x-locale': locale },
  };
}

/** Sign-in — password, phone OTP, and the MFA step-up, all client-side steps over one server session. */
export default async function LoginPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('auth');

  return (
    <main className="page container auth-page">
      <h1>{t('title')}</h1>
      <p className="lede">{t('subtitle')}</p>
      <LoginForm />
    </main>
  );
}
