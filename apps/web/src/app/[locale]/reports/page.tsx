import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';

import { ReportPanel } from '@/components/report-panel';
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
  const t = await getTranslations({ locale, namespace: 'reports' });
  return {
    title: `${t('title')} — popelry`,
    description: t('seoDescription'),
    robots: { index: true, follow: true },
    other: { 'x-locale': locale },
  };
}

/** AI-generated reports (career, love, marriage, direction) — labelled and disclaimed. */
export default async function ReportsPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('reports');

  return (
    <main className="page container">
      <h1>{t('title')}</h1>
      <p className="lede">{t('subtitle')}</p>
      <ReportPanel />
    </main>
  );
}
