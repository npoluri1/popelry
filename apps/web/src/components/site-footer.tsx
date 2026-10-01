import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { SparkleIcon } from './icons';

/**
 * Site footer.
 *
 * The AI disclosure lives here as well as in the ask card on purpose. FSD 8.8
 * requires the customer to always know when AI is involved, and a visitor who
 * scrolls past the form without using it has still seen this product. Putting
 * the notice only next to the input makes it a form label instead of a standing
 * disclosure.
 *
 * Legal links are placeholders and are rendered as text, not links, because
 * there are no legal pages yet. A legal link that 404s is a compliance problem
 * dressed up as navigation.
 */
export async function SiteFooter({ locale }: { locale: string }) {
  const t = await getTranslations('nav');
  const tLegal = await getTranslations('legal');
  const tSafety = await getTranslations('safety');

  return (
    <footer className="site-footer">
      <div className="container">
        <div className="site-footer__grid">
          <div>
            <div className="site-footer__brand">
              <span className="brand__mark" aria-hidden="true">
                <SparkleIcon size={16} />
              </span>{' '}
              popelry
            </div>
            <p className="site-footer__link">{t('footerTagline')}</p>
            <p style={{ marginTop: 'var(--space-3)' }}>
              <span className="ai-badge">
                <SparkleIcon size={12} />
                {tSafety('aiDisclosureShort')}
              </span>
            </p>
          </div>

          <nav aria-label={t('product')}>
            <h2 className="site-footer__heading">{t('product')}</h2>
            <Link className="site-footer__link" href={`/${locale}#how`}>
              {t('howItWorks')}
            </Link>
            <Link className="site-footer__link" href={`/${locale}#categories`}>
              {t('categories')}
            </Link>
            <Link className="site-footer__link" href={`/${locale}#experts`}>
              {t('experts')}
            </Link>
          </nav>

          <nav aria-label={t('trust')}>
            <h2 className="site-footer__heading">{t('trust')}</h2>
            <Link className="site-footer__link" href={`/${locale}#trust`}>
              {t('verification')}
            </Link>
            <Link className="site-footer__link" href={`/${locale}#trust`}>
              {t('safetyTitle')}
            </Link>
          </nav>

          <div>
            <h2 className="site-footer__heading">{t('legal')}</h2>
            <span className="site-footer__link">{tLegal('terms')}</span>
            <span className="site-footer__link">{tLegal('privacy')}</span>
            <span className="site-footer__link">{tLegal('refundPolicy')}</span>
            <span className="site-footer__link">{tLegal('aiDisclosure')}</span>
          </div>
        </div>

        <div className="site-footer__legal">
          <p>{t('legalPending')}</p>
          <p>
            {t('markets')} · {t('currencyNote')}
          </p>
        </div>
      </div>
    </footer>
  );
}
