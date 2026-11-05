import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { FEATURE_CATEGORIES, distinctFeatures, type Feature } from '@/lib/features';
import { routing, type Locale } from '@/i18n/routing';
import { SparkleIcon, SearchIcon, ArrowRightIcon } from '@/components/icons';
import { FeatureCard } from '@/components/feature-card';

export function generateStaticParams() {
  const locales = routing.locales;
  return locales.map((l) => ({ locale: l }));
}

export default async function FeaturesPage({ params }: { params: Promise<{ locale: Locale; key?: string }> }) {
  const { locale } = await params;
  const t = await getTranslations('features');
  const tCat = await getTranslations('features.categories');
  const tNav = await getTranslations('nav');

  const features = distinctFeatures();

  return (
    <main className="page">
      <section className="features-hero">
        <div className="container">
          <p className="hero__eyebrow">
            <SparkleIcon size={13} />
            {t('heroEyebrow')}
          </p>
          <h1 className="hero__title">{t('heroTitle')}</h1>
          <p className="hero__subtitle">{t('heroSubtitle')}</p>
          <div className="hero__stats">
            <div>
              <div className="hero__stat-value">{features.length}</div>
              <div className="hero__stat-label">{t('statFeatures')}</div>
            </div>
            <div>
              <div className="hero__stat-value">{FEATURE_CATEGORIES.length}</div>
              <div className="hero__stat-label">{t('statCategories')}</div>
            </div>
            <div>
              <div className="hero__stat-value">10</div>
              <div className="hero__stat-label">{t('statLanguages')}</div>
            </div>
          </div>
        </div>
      </section>

      <section className="section container" style={{ paddingBlockStart: 0 }}>
        <div className="features-search">
          <SearchIcon size={16} />
          <input
            type="search"
            className="features-search__input"
            placeholder={t('searchPlaceholder')}
            id="feature-search"
          />
          <p className="features-search__hint">{t('searchHint')}</p>
        </div>
      </section>

      {FEATURE_CATEGORIES.map((cat) => (
        <section key={cat.key} className="section container" id={cat.key}>
          <div className="section__head">
            <div>
              <h2 className="section__title">{tCat(`${cat.key}.title`)}</h2>
              <p className="section__subtitle">{tCat(`${cat.key}.description`)}</p>
            </div>
          </div>
          <div className="cat-features">
            {features
              .filter((f) => f.category.key === cat.key)
              .map((feature) => (
                <Link href={`/${locale}/features/${feature.key}`} key={feature.key}>
                  <FeatureCard feature={feature} locale={locale} />
                </Link>
              ))}
          </div>
        </section>
      ))}

      <section className="section container features-cta">
        <div className="features-cta__inner">
          <div>
            <h2 className="features-cta__title">{t('ctaTitle')}</h2>
            <p className="features-cta__body">{t('ctaBody')}</p>
          </div>
          <Link className="btn btn--primary btn--lg" href={`/${locale}/signup`}>
            <SparkleIcon size={16} />
            {tNav('signUp')}
          </Link>
        </div>
      </section>
    </main>
  );
}
