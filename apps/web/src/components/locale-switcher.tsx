'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { routing } from '@/i18n/routing';

/**
 * Locale switcher — the header's second client island.
 *
 * Swaps the locale segment of the *current* path rather than bouncing to the
 * home page: a reader halfway down a horoscope page who switches to Hindi
 * should land on the Hindi horoscope, not lose their place.
 */
export function LocaleSwitcher() {
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const t = useTranslations('nav');

  const switchTo = (next: string) => {
    const segments = pathname.split('/');
    // `/{locale}/rest` → `/{next}/rest`; a bare `/{locale}` → `/{next}`.
    const rest = segments.slice(2).join('/');
    router.push(`/${next}${rest ? `/${rest}` : ''}`);
  };

  return (
    <label className="lang lang--switch">
      <span className="visually-hidden">{t('currentLanguage')}</span>
      <span aria-hidden="true">🌐</span>
      <select
        aria-label={t('currentLanguage')}
        value={locale}
        onChange={(event) => switchTo(event.target.value)}
      >
        {routing.locales.map((entry) => (
          <option key={entry} value={entry}>
            {entry.toUpperCase()}
          </option>
        ))}
      </select>
    </label>
  );
}
