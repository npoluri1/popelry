import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';

import { BusinessSignup } from '@/components/auth/business-signup';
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
  const t = await getTranslations({ locale, namespace: 'businessSignup' });
  return {
    title: `${t('title')} — popelry`,
    robots: { index: false, follow: true },
    other: { 'x-locale': locale },
  };
}

/**
 * Business signup funnel — the organisational counterpart to the expert funnel.
 * Dynamic because the applicant's saved application is per-person; a cached
 * page would show one business another's details.
 */
export default async function BusinessSignupPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('businessSignup');

  return (
    <main className="page container auth-page">
      <h1>{t('title')}</h1>
      <p className="lede">{t('subtitle')}</p>
      <BusinessSignup />
    </main>
  );
}
