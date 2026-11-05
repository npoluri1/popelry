import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';

import { PrivacyPanel } from '@/components/privacy-panel';
import { devAuthEnabled } from '@/lib/dev-session';
import { routing, type Locale } from '@/i18n/routing';

/**
 * Data-subject rights — Stage 9.
 *
 * Dynamic, for the same reason the bookings page is: this is per-person state, and a
 * cached privacy page is a page that tells someone their erasure did not happen.
 *
 * Noindex, also deliberate. A privacy settings page has nothing a crawler should
 * index, and it renders differently per requester once a session exists.
 *
 * The previous version of this page hardcoded English strings in a `[locale]` route,
 * ignored its own response body, and told the user an export was ready by reading a
 * `message` field the backend has never sent.
 */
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
  const t = await getTranslations({ locale, namespace: 'privacy' });
  return {
    title: `${t('title')} — popelry`,
    robots: { index: false, follow: true },
    other: { 'x-locale': locale },
  };
}

export default async function PrivacyPage({
  params,
}: {
  params: Promise<{ locale: Locale }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const t = await getTranslations('privacy');

  return (
    <main className="page container">
      <h1>{t('title')}</h1>
      <p className="lede">{t('subtitle')}</p>

      <PrivacyPanel enabled={devAuthEnabled()} />
    </main>
  );
}
