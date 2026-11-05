import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { AccountMenu } from './auth/account-menu';
import { LocaleSwitcher } from './locale-switcher';
import {
  BoltIcon,
  BriefcaseIcon,
  CalendarIcon,
  CompassIcon,
  CpuIcon,
  FileIcon,
  InfoIcon,
  KundliIcon,
  SearchIcon,
  ShieldCheckIcon,
  SparkleIcon,
  SunIcon,
  UsersIcon,
  WalletIcon,
} from './icons';
import { ShortlistCount } from './shortlist-toggle';

/**
 * Site header.
 *
 * A server component. The only client-side behaviour on this header is the
 * shortlist count, the locale switcher and the account island — each one is a
 * leaf that reads its own state, so the rest of the header still ships as
 * static HTML and every page keeps its rendering.
 *
 * Sign-in is real: `AccountMenu` resolves the session from `/api/auth/me` and
 * shows either the entrance controls or the account menu. The one call to
 * action that always points at something that works is still the ask card.
 *
 * Every nav link carries a decorative icon. The reference layout (AstroTalk)
 * leads each entry with a glyph because the header is scanned, not read — the
 * icon carries the category and the label confirms it. All icons are
 * `aria-hidden` inside the link, so the accessible name is the label alone and
 * a screen reader never announces "image".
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
            <InfoIcon size={15} />
            {t('howItWorks')}
          </Link>
          <Link className="nav__link" href={`/${locale}#categories`}>
            <CpuIcon size={15} />
            {t('categories')}
          </Link>
          {/* The directory, not the home-page expert rail. A visitor arriving from
              a search result wants to browse by filters, and the home rail is only
              the top six, available now, in one market. */}
          <Link className="nav__link" href={`/${locale}/experts`}>
            <SearchIcon size={15} />
            {t('directory')}
          </Link>
          <Link className="nav__link" href={`/${locale}#trust`}>
            <ShieldCheckIcon size={15} />
            {t('trust')}
          </Link>
          {/* Stages 4 and 5. Unlike the sign-in control this header deliberately
              does not have, this link goes somewhere: the bookings page renders
              the customer's own bookings, and says so plainly when the local
              booking seam is off rather than opening a dead end. */}
          <Link className="nav__link" href={`/${locale}/bookings`}>
            <CalendarIcon size={15} />
            {t('bookings')}
          </Link>
          {/* The recruiting funnel (Stage 10). It has its own page, so it belongs in
              the nav — a page reachable only by typing the URL is a page nobody
              reaches. */}
          <Link className="nav__link" href={`/${locale}/signup/expert`}>
            <BriefcaseIcon size={15} />
            {t('becomeExpert')}
          </Link>
          {/* The consultation surfaces: horoscope and kundli are the free,
              no-signup-needed reasons to come back daily — the same reason every
              consumer consultation app leads with them. */}
          <Link className="nav__link" href={`/${locale}/horoscope`}>
            <SunIcon size={15} />
            {t('horoscope')}
          </Link>
          <Link className="nav__link" href={`/${locale}/kundli`}>
            <KundliIcon size={15} />
            {t('kundli')}
          </Link>
          <Link className="nav__link" href={`/${locale}/live`}>
            <BoltIcon size={15} />
            {t('live')}
          </Link>
          {/* Wallet and reports: the two AstroTalk options (map #8 and #9) that
              have real pages but no header entry. A wallet a customer cannot find
              is a wallet they will not recharge, and a reports link they must type
              is a sale lost to a bookmark. */}
          <Link className="nav__link" href={`/${locale}/wallet`}>
            <WalletIcon size={15} />
            {t('wallet')}
          </Link>
          <Link className="nav__link" href={`/${locale}/reports`}>
            <FileIcon size={15} />
            {t('reports')}
          </Link>
          <Link className="nav__link" href={`/${locale}/features`}>
            <CompassIcon size={15} />
            {t('features')}
          </Link>
        </nav>

        <div className="site-header__actions">
          {/* The locale is a control now: the switcher keeps the current path. */}
          <LocaleSwitcher />

          {/* A client island, and the only one in the header. It renders nothing at
              all until storage has been read and something is on the list, so the
              static page ships no more JavaScript than before for the majority of
              visits — a permanent "0 shortlisted" badge would be a control that
              most visitors can never use. */}
          <ShortlistCount />

          {/* The session island: sign in / sign up when anonymous, the account
              menu when not. Renders nothing while `me` is in flight, so nobody
              sees a sign-in flash mid-session. */}
          <AccountMenu />

          <Link className="btn btn--primary" href={`/${locale}#ask`}>
            <SparkleIcon size={14} />
            {t('askAi')}
          </Link>
        </div>
      </div>
    </header>
  );
}
