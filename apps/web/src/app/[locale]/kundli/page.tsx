import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';

import { KundliPanel } from '@/components/kundli-panel';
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
  const t = await getTranslations({ locale, namespace: 'kundli' });
  return {
    title: `${t('title')} — popelry`,
    description: t('seoDescription'),
    robots: { index: true, follow: true },
    other: { 'x-locale': locale },
  };
}

/** Birth chart + 36-point matching. Both computations run server-side in the AI platform. */
export default async function KundliPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('kundli');

  return (
    <main className="page container">
      <h1>{t('title')}</h1>
      <p className="lede">{t('subtitle')}</p>
      <KundliPanel />
    </main>
  );
}
