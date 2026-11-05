import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations, setRequestLocale } from 'next-intl/server';

import { ExpertCard, type AvatarTone } from '@/components/expert-card';
import { routing, type Locale } from '@/i18n/routing';
import { fetchExperts } from '@/lib/experts-api';
import { DEMO_MARKET } from '@/lib/market';

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: Locale }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'live' });
  return {
    title: `${t('title')} — popelry`,
    description: t('seoDescription'),
    robots: { index: true, follow: true },
    other: { 'x-locale': locale },
  };
}

const AVATAR_TONES: readonly AvatarTone[] = ['a', 'b', 'c', 'd', 'e', 'f'];

/**
 * "Online now" — the roster a consultation app opens with.
 *
 * Every card is real: `available_now=true` queries the experts table, so the
 * green dot means the backend says this expert has a bookable window right
 * now, not that a design wanted one. Falls back to the seed roster when the
 * backend is not running, and says so on the page.
 */
export default async function LivePage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('live');
  const tNav = await getTranslations('nav');

  const { experts, source } = await fetchExperts({
    countryCode: DEMO_MARKET.code,
    availableNow: true,
    limit: 12,
    locale,
  });

  return (
    <main className="page container">
      <h1>{t('title')}</h1>
      <p className="lede">{t('subtitle')}</p>
      {source === 'seed' ? <p className="form-notice">{t('fromSeed')}</p> : null}

      <div className="expert-grid">
        {experts.map((expert, index) => (
          <ExpertCard
            key={expert.id}
            expert={expert}
            market={DEMO_MARKET}
            tone={AVATAR_TONES[index % AVATAR_TONES.length]!}
            locale={locale}
          />
        ))}
      </div>

      {experts.length === 0 ? <p className="form-notice">{t('empty')}</p> : null}

      <section className="section container" style={{ paddingInline: 0 }}>
        <div className="section__head">
          <div>
            <h2 className="section__title">{t('ctaTitle')}</h2>
            <p className="section__subtitle">{t('ctaSubtitle')}</p>
          </div>
          <Link className="btn btn--primary" href={`/${locale}#ask`}>
            {tNav('askAi')}
          </Link>
        </div>
      </section>
    </main>
  );
}
