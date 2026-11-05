import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';

import { ExpertSignup } from '@/components/expert-signup';
import { devAuthEnabled } from '@/lib/dev-session';
import { loadProgress, OnboardingApiError } from '@/lib/onboarding-api';
import { routing, type Locale } from '@/i18n/routing';

/**
 * Applying to join as a verified expert — Stage 10.
 *
 * Dynamic, because the applicant's funnel state is per-person and changes as they type: a cached
 * step one is a form that silently discards the four steps they already did.
 *
 * The progress is read on the server so the first paint already shows the right step. A failure to
 * read is passed down as `null` rather than thrown — a brand-new applicant asking "where am I?"
 * gets step one, and an unreachable backend gets the same page with an empty funnel rather than a
 * 500. The client re-reads through the route handler as soon as it saves anything.
 *
 * The stub this replaced imported `lucide-react`, which is not in `package.json`, so it broke
 * `tsc --noEmit`; and its `handleNext` incremented a `useState` counter without ever calling the
 * backend, so no application was ever created.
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
  const t = await getTranslations({ locale, namespace: 'signup' });
  return {
    title: `${t('title')} — popelry`,
    // An application form has nothing for a crawler, and it renders differently per applicant.
    robots: { index: false, follow: true },
    other: { 'x-locale': locale },
  };
}

export default async function ExpertSignupPage({
  params,
}: {
  params: Promise<{ locale: Locale }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const t = await getTranslations('signup');
  const enabled = devAuthEnabled();

  let initial = null;
  if (enabled) {
    try {
      initial = await loadProgress();
    } catch (error) {
      // Logged rather than swallowed: a 500 here is a real outage, and the visitor's next action
      // is to try again, which they can do without us having told them anything is wrong.
      console.error('onboarding progress read failed', error);
      if (!(error instanceof OnboardingApiError)) {
        console.error('unexpected failure reading onboarding progress');
      }
    }
  }

  return (
    <main className="page container">
      <h1>{t('title')}</h1>
      <p className="lede">{t('subtitle')}</p>

      <ExpertSignup enabled={enabled} initial={initial} />
    </main>
  );
}
