import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { GlobeIcon, SparkleIcon } from './icons';
import { ShortlistCount } from './shortlist-toggle';

/**
 * Site header.
 *
 * A server component. The only client-side behaviour on this site is the ask
 * form, and a header that shipped as JavaScript would cost every page its static
 * rendering for a menu.
 *
 * There is deliberately no sign-in button. Authentication is Stage 1, and a
 * button that opens nothing is worse than no button: it teaches the user that
 * this product's controls are decorative. The one call to action here points at
 * the ask card, which works.
 */
export async function SiteHeader({ locale }: { locale: string }) {
  const t = await getTranslations('nav');

  return (
    <header className="site-header">
      <div className="container site-header__inner">
        <Link href={`/${locale}`} className="brand">
          <span className="brand__mark" aria-hidden="true">
            <SparkleIcon size={18} />
          </span>
          popelry
        </Link>

        <nav className="nav" aria-label={t('primary')}>
          <Link className="nav__link" href={`/${locale}#how`}>
            {t('howItWorks')}
          </Link>
          <Link className="nav__link" href={`/${locale}#categories`}>
            {t('categories')}
          </Link>
          {/* The directory, not the home-page expert rail. A visitor arriving from
              a search result wants to browse by filters, and the home rail is only
              the top six, available now, in one market. */}
          <Link className="nav__link" href={`/${locale}/experts`}>
            {t('directory')}
          </Link>
          <Link className="nav__link" href={`/${locale}#trust`}>
            {t('trust')}
          </Link>
          {/* Stages 4 and 5. Unlike the sign-in control this header deliberately
              does not have, this link goes somewhere: the bookings page renders
              the customer's own bookings, and says so plainly when the local
              booking seam is off rather than opening a dead end. */}
          <Link className="nav__link" href={`/${locale}/bookings`}>
            {t('bookings')}
          </Link>
        </nav>

        <div className="site-header__actions">
          {/* The locale is in the URL, so this states the truth rather than
              offering a menu that does not exist yet. */}
          <span className="lang">
            <GlobeIcon size={14} />
            <span aria-hidden="true">{locale.toUpperCase()}</span>
            <span className="visually-hidden">{t('currentLanguage')}</span>
          </span>

          {/* A client island, and the only one in the header. It renders nothing at
              all until storage has been read and something is on the list, so the
              static page ships no more JavaScript than before for the majority of
              visits — a permanent "0 shortlisted" badge would be a control that
              most visitors can never use. */}
          <ShortlistCount />

          <Link className="btn btn--primary" href={`/${locale}#ask`}>
            {t('askAi')}
          </Link>
        </div>
      </div>
    </header>
  );
}
