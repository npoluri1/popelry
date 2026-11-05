import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';

import { HoroscopePanel } from '@/components/horoscope-panel';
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
  const t = await getTranslations({ locale, namespace: 'horoscope' });
  return {
    title: `${t('title')} — popelry`,
    description: t('seoDescription'),
    // Useful, distinct content per locale — the F2 gate's shape, not a stub.
    robots: { index: true, follow: true },
    other: { 'x-locale': locale },
  };
}

/** Free daily/weekly/monthly/yearly horoscope — the daily-habit entry point. */
export default async function HoroscopePage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('horoscope');

  return (
    <main className="page container">
      <h1>{t('title')}</h1>
      <p className="lede">{t('subtitle')}</p>
      <HoroscopePanel />
    </main>
  );
}
