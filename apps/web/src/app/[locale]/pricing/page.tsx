import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations, setRequestLocale } from 'next-intl/server';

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
  const t = await getTranslations({ locale, namespace: 'pricing' });
  return {
    title: `${t('seoTitle')} — popelry`,
    description: t('seoDescription'),
    robots: { index: true, follow: true },
    other: { 'x-locale': locale },
  };
}

/**
 * Pricing — Stage 10, item F4 (real copy, not a placeholder).
 *
 * Every claim here is a mechanism the platform already has: the estimate comes
 * from `PricingEstimateController`, the meter is the booking consultation clock,
 * the wallet is the V16 module, and the ledger is double-entry with idempotent
 * money paths. The one thing that is *not* settled — the rates themselves — says
 * so in the closing note rather than being dressed up as fixed prices.
 */
export default async function PricingPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('pricing');

  return (
    <main className="page container">
      <h1>{t('title')}</h1>
      <p className="lede">{t('subtitle')}</p>

      <section className="section">
        <div className="section__head">
          <div>
            <h2 className="section__title">{t('freeTitle')}</h2>
            <p className="section__subtitle">{t('freeBody')}</p>
          </div>
        </div>
        <div className="steps">
          <div className="step">
            <h3 className="step__title">{t('free1')}</h3>
          </div>
          <div className="step">
            <h3 className="step__title">{t('free2')}</h3>
          </div>
          <div className="step">
            <h3 className="step__title">{t('free3')}</h3>
          </div>
          <div className="step">
            <h3 className="step__title">{t('free4')}</h3>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="section__head">
          <div>
            <h2 className="section__title">{t('estimateTitle')}</h2>
            <p className="section__subtitle">{t('estimateBody')}</p>
          </div>
        </div>
        <div className="steps">
          <div className="step">
            <h3 className="step__title">{t('meteredTitle')}</h3>
            <p className="step__body">{t('meteredBody')}</p>
          </div>
          <div className="step">
            <h3 className="step__title">{t('walletTitle')}</h3>
            <p className="step__body">{t('walletBody')}</p>
          </div>
          <div className="step">
            <h3 className="step__title">{t('creditTitle')}</h3>
            <p className="step__body">{t('creditBody')}</p>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="section__head">
          <div>
            <h2 className="section__title">{t('modelsTitle')}</h2>
          </div>
        </div>
        <div className="steps">
          <div className="step">
            <h3 className="step__title">{t('model1Title')}</h3>
            <p className="step__body">{t('model1Body')}</p>
          </div>
          <div className="step">
            <h3 className="step__title">{t('model2Title')}</h3>
            <p className="step__body">{t('model2Body')}</p>
          </div>
          <div className="step">
            <h3 className="step__title">{t('model3Title')}</h3>
            <p className="step__body">{t('model3Body')}</p>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="card">
          <h2>{t('honestTitle')}</h2>
          <p className="lede">{t('honestBody')}</p>
          <p style={{ marginTop: 'var(--space-4)', display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
            <Link className="btn btn--primary" href={`/${locale}/wallet`}>
              {t('walletAction')}
            </Link>
            <Link className="btn" href={`/${locale}#ask`}>
              {t('ctaAction')}
            </Link>
          </p>
        </div>
      </section>
    </main>
  );
}
