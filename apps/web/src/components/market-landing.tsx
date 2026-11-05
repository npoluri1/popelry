import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { asLocale } from '@/i18n/routing';

import { SparkleIcon } from './icons';

/**
 * Country landing page body — Stage 10, item F3.
 *
 * One component, two markets, and the copy is deliberately *different* rather
 * than a template with the country name swapped: India is eight languages and
 * Razorpay in rupees, Singapore is four languages and Stripe in SGD, and what
 * people ask for differs because the licensed-profession questions differ. A
 * thin duplicate per country is exactly the shape the F2/F3 gate rejects, so
 * each section is written per market in `messages/*.json` (`market.in.*`,
 * `market.sg.*`) and this file only lays them out.
 *
 * Every fact asserted here comes from configuration the platform already
 * holds — `countries`/`country_config` (languages, currency, payment provider)
 * and the catalogue — never from a hardcode in this component.
 */
export async function MarketLanding({ locale, country }: { locale: string; country: 'in' | 'sg' }) {
  const t = await getTranslations({ locale, namespace: `market.${country}` });
  const tHow = await getTranslations('how');
  const tCta = await getTranslations('ask');

  const steps = [1, 2, 3, 4] as const;

  return (
    <main className="page container">
      <section className="hero">
        <div className="hero__inner">
          <div className="hero__eyebrow">{t('eyebrow')}</div>
          <h1 className="hero__title">{t('title')}</h1>
          <p className="hero__subtitle">{t('lede')}</p>
        </div>
      </section>

      <section className="section">
        <div className="section__head">
          <div>
            <h2 className="section__title">{t('languagesTitle')}</h2>
            <p className="section__subtitle">{t('languagesBody')}</p>
          </div>
        </div>
        <div className="steps">
          <div className="step">
            <h3 className="step__title">{t('moneyTitle')}</h3>
            <p className="step__body">{t('moneyBody')}</p>
          </div>
          <div className="step">
            <h3 className="step__title">{t('toolsTitle')}</h3>
            <p className="step__body">{t('toolsBody')}</p>
          </div>
          <div className="step">
            <h3 className="step__title">{t('popularTitle')}</h3>
            <p className="step__body">{t('popularBody')}</p>
          </div>
          <div className="step">
            <h3 className="step__title">{t('trustTitle')}</h3>
            <p className="step__body">{t('trustBody')}</p>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="section__head">
          <div>
            <h2 className="section__title">{tHow('title')}</h2>
            <p className="section__subtitle">{tHow('subtitle')}</p>
          </div>
        </div>
        <div className="steps">
          {steps.map((step) => (
            <div className="step" key={step}>
              <div className="step__index" aria-hidden="true">
                {step}
              </div>
              <h3 className="step__title">{tHow(`step${step}Title`)}</h3>
              <p className="step__body">{tHow(`step${step}Body`)}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="section">
        <div className="card">
          <h2>{t('ctaTitle')}</h2>
          <p className="lede">{t('ctaBody')}</p>
          <p style={{ marginTop: 'var(--space-4)', display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
            <Link className="btn btn--primary" href={`/${asLocale(locale)}#ask`}>
              <SparkleIcon size={14} /> {t('ctaAction')}
            </Link>
            <Link className="btn" href={`/${asLocale(locale)}/signup`}>
              {tCta('submit')}
            </Link>
          </p>
        </div>
      </section>
    </main>
  );
}
