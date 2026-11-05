import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';

import { MarketLanding } from '@/components/market-landing';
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
  const t = await getTranslations({ locale, namespace: 'market.sg' });
  return {
    title: `${t('seoTitle')} — popelry`,
    description: t('seoDescription'),
    robots: { index: true, follow: true },
    other: { 'x-locale': locale, 'x-market': 'SG' },
  };
}

/** Singapore landing — market page (F3). Copy lives in `market.sg`, not here. */
export default async function SingaporePage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <MarketLanding locale={locale} country="sg" />;
}
