import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { ClockIcon, CpuIcon, SparkleIcon, StarIcon, UsersIcon } from './icons';

/**
 * Bottom tab bar, shown below 860px only.
 *
 * The web app and the mobile apps are the same product, and a phone browser is
 * the most common way an Indian customer will first meet it. A desktop-shaped
 * page loaded on a phone reads as "this is not for me", so the small-screen
 * layout gets app-shaped navigation rather than a squeezed nav bar.
 *
 * Anchor links only. There are two real destinations today (`/` and a category);
 * the other two scroll to sections on the page, which is where the content is.
 */
export async function TabBar({ locale }: { locale: string }) {
  const t = await getTranslations('nav');

  return (
    <nav className="tabbar" aria-label={t('primary')}>
      <Link className="tabbar__item tabbar__item--active" href={`/${locale}`}>
        <SparkleIcon size={18} />
        {t('home')}
      </Link>
      <Link className="tabbar__item" href={`/${locale}#categories`}>
        <CpuIcon size={18} />
        {t('categories')}
      </Link>
      <Link className="tabbar__item" href={`/${locale}/experts`}>
        <UsersIcon size={18} />
        {t('experts')}
      </Link>
      {/* The shortlist, on the phone. Comparing three experts is a phone activity —
          thumb-scrolling a table is not — and a customer who shortlisted on a
          desktop and then opened the site on a phone had no way back to the list
          they built. */}
      <Link className="tabbar__item" href={`/${locale}/shortlist`}>
        <StarIcon size={18} />
        {t('shortlist')}
      </Link>
      <Link className="tabbar__item" href={`/${locale}/cases`}>
        <ClockIcon size={18} />
        {t('cases')}
      </Link>
    </nav>
  );
}
