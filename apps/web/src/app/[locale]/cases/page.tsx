import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';

import { AskForm } from '@/components/ask-form';
import { DemandRadar } from '@/components/demand-radar';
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
  const t = await getTranslations({ locale, namespace: 'demand' });

  return {
    title: t('title'),
    description: t('subtitle'),
    // Per-device state, like the shortlist. There is no canonical version of this
    // page any crawler could index, and indexing a URL that changes per visitor
    // invites a penalty without earning a listing.
    robots: { index: false, follow: true },
    other: { 'x-locale': locale },
  };
}

/**
 * Demand Radar — the unanswered demand on this device.
 *
 * A single page for the radar and the cases, because they are the same honest
 * answer to the same situation. When the AI finds nobody, the request is kept so
 * the gap is visible; when the customer comes back, the case is kept so they do
 * not describe the problem twice.
 *
 * ## Why both under one roof
 *
 * A customer who is told "nobody does this yet" wants to know (a) what will happen
 * to their request and (b) how to pick it back up. The radar answers the first —
 * "your requests are here, aggregated, on this device" — and the ask form starts
 * the thread that answers the second. Splitting them across routes would make each
 * page half of a conversation.
 */
export default async function CasesPage({
  params,
}: {
  params: Promise<{ locale: Locale }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const t = await getTranslations('cases');

  return (
    <main className="page container">
      <h1>{t('title')}</h1>
      <p className="lede">{t('subtitle')}</p>
      <p className="muted" style={{ fontSize: 'var(--text-xs)' }}>
        {t('localOnly')}
      </p>

      <div style={{ marginTop: 'var(--space-8)' }}>
        <AskForm />
      </div>

      <section className="section" id="demand" style={{ marginTop: 'var(--space-10)' }}>
        <DemandRadar />
      </section>
    </main>
  );
}