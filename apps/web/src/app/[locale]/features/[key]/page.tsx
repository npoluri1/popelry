import { notFound } from 'next/navigation';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { findFeature, distinctFeatures, FEATURE_CATEGORIES, MARKET_LABELS, type Feature } from '@/lib/features';
import { routing, type Locale } from '@/i18n/routing';
import { ArrowRightIcon, ChevronLeftIcon } from '@/components/icons';

export function generateStaticParams() {
  const locales = routing.locales;
  const keys = distinctFeatures().slice(0, 20).map((f) => f.key);
  return locales.flatMap((l) => keys.map((k) => ({ locale: l, key: k })));
}

export default async function FeatureDetailPage({
  params,
}: {
  params: Promise<{ locale: Locale; key: string }>;
}) {
  const { locale, key } = await params;
  const feature = findFeature(key);

  if (!feature) {
    notFound();
  }

  const t = await getTranslations('features.detail');
  const tCat = await getTranslations('features.categories');
  const tNav = await getTranslations('nav');

  const categoryLabel = tCat(`${feature.category.key}.title`);
  const marketsInScope = feature.markets.map((m) => MARKET_LABELS[m]);

  return (
    <main className="page">
      <div className="container feature-detail">
        {/* Back link */}        <Link href={`/${locale}/features`} className="feature-detail__back">
          <ChevronLeftIcon size={16} />
          {t('backToFeatures')}
        </Link>

        {/* Header */}
        <header className="feature-detail__header">
          <div className="feature-detail__category">
            <span className="feature-detail__category-badge" data-category={feature.category.key}>
              {categoryLabel}
            </span>
            <span className="feature-detail__pricing-badge" data-pricing={feature.pricing}>
              {feature.pricing === 'free' ? 'Free' : feature.pricing === 'freemium' ? 'Free + Paid' : 'Paid'}
            </span>
          </div>
          <h1 className="feature-detail__title">
            {feature.key.replace(/_/g, ' ')}
          </h1>
          <p className="feature-detail__hook">{feature.hook}</p>
          <p className="feature-detail__description">{feature.description}</p>
        </header>

        {/* What you get */}
        <section className="feature-detail__gets">
          <h2 className="feature-detail__gets-title">{t('getsTitle')}</h2>
          <ul className="feature-detail__gets-list">
            {feature.gets.map((g) => (
              <li key={g} className="feature-detail__get">
                <span className="feature-detail__get-bullet" data-live={feature.live}>
                  {feature.live ? '✓' : '◈'}
                </span>
                {g}
              </li>
            ))}
          </ul>
        </section>

        {/* Detail sections */}
        {feature.detailSections && feature.detailSections.length > 0 && (
          <section className="feature-detail__sections">
            {feature.detailSections.map((section, index) => (
              <div key={index} className="feature-detail__section">
                <h2 className="feature-detail__section-title">{section.heading}</h2>
                <p className="feature-detail__section-body">{section.body}</p>
              </div>
            ))}
          </section>
        )}

        {/* Markets */}
        <section className="feature-detail__markets">
          <h2 className="feature-detail__markets-title">{t('marketsTitle')}</h2>
          <div className="feature-detail__markets-list">
            {marketsInScope.map((m) => (
              <span key={m} className="feature-detail__market-tag">{m}</span>
            ))}
          </div>
          <p className="feature-detail__markets-note">{t('marketsNote')}</p>
        </section>

        {/* Price table */}
        {feature.pricePerMarket && (
          <section className="feature-detail__pricing">
            <h2 className="feature-detail__pricing-title">{t('pricingTitle')}</h2>
            <table className="feature-detail__price-table">
              <thead>
                <tr>
                  <th>Market</th>
                  <th>Starting price</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(feature.pricePerMarket).map(([market, price]) => (
                  <tr key={market}>
                    <td className="feature-detail__price-market">{MARKET_LABELS[market as keyof typeof MARKET_LABELS]}</td>
                    <td className="feature-detail__price-amount">
                      {price < 10000 ? `${price}¢` : `$${(price / 100).toFixed(2)}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {/* CTA */}
        <section className="feature-detail__cta">
          <div className="feature-detail__cta-inner">
            <div>
              <h2 className="feature-detail__cta-title">{t('ctaTitle')}</h2>
              <p className="feature-detail__cta-body">{t('ctaBody')}</p>
            </div>
            <Link className="btn btn--primary btn--lg" href={`/${locale}/signup`}>
              <ArrowRightIcon size={16} />
              {tNav('signUp')}
            </Link>
          </div>
        </section>

        {/* Breadcrumb */}
        <nav className="feature-detail__breadcrumb">
          <Link href={`/${locale}/features`}>{tNav('features')}</Link>
          <ArrowRightIcon size={14} />
          <span aria-current="page">{feature.key.replace(/_/g, ' ')}</span>
        </nav>
      </div>
    </main>
  );
}


