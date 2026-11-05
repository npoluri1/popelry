'use client';

import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';

import { asLocale } from '@/i18n/routing';
import { useAuth } from './auth-provider';

/**
 * The header's auth island — a client component inside an otherwise static
 * server header, same pattern as `ShortlistCount`.
 *
 * Renders nothing while `me` is in flight (no flash of "Sign in" for someone
 * who is signed in), then either the two entrance controls or the account
 * menu. Every destination is a real page: the rule this header used to state
 * about decorative buttons applies to sign-in exactly as it did to the ask CTA.
 */
export function AccountMenu() {
  const { user, loading, signOut } = useAuth();
  const locale = asLocale(useLocale());
  const t = useTranslations('auth');

  if (loading) {
    return <span className="account-menu account-menu--loading" aria-hidden="true" />;
  }

  if (!user) {
    return (
      <div className="account-menu">
        <Link className="btn btn--ghost" href={`/${locale}/login`}>
          {t('signIn')}
        </Link>
        <Link className="btn btn--primary" href={`/${locale}/signup`}>
          {t('createAccount')}
        </Link>
      </div>
    );
  }

  const label = user.displayName || user.email || user.phone || t('account');

  return (
    <div className="account-menu">
      <Link className="account-menu__name" href={`/${locale}/account`}>
        {label}
      </Link>
      <button type="button" className="btn btn--ghost" onClick={() => void signOut()}>
        {t('signOut')}
      </button>
    </div>
  );
}
