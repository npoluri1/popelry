import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';

import { ShortlistCompare } from '@/components/shortlist-compare';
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
  return {
    // Noindex, and this is deliberate rather than an oversight. A shortlist is
    // per-device state that no visitor can ever see another visitor's copy of, so
    // there is nothing on this page for a crawler to index — and a URL that
    // renders differently for every requester while being marked indexable is
    // exactly the sort of thing search engines penalise. Excluded, followed,
    // and linked internally from the expert pages.
    robots: { index: false, follow: true },
    other: { 'x-locale': locale },
  };
}

export default async function ShortlistPage({
  params,
}: {
  params: Promise<{ locale: Locale }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const t = await getTranslations('shortlist');

  return (
    <main className="page container">
      <h1>{t('title')}</h1>
      <p className="lede">{t('subtitle')}</p>

      <div style={{ marginTop: 'var(--space-8)' }}>
        <ShortlistCompare />
      </div>
    </main>
  );
}
