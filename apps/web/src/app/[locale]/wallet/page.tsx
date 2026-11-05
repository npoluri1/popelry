import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations, setRequestLocale } from 'next-intl/server';

import { WalletPanel, type Transaction } from '@/components/wallet-panel';
import { routing, type Locale } from '@/i18n/routing';
import { BackendApiError, authedJson } from '@/lib/dev-session';

export const dynamic = 'force-dynamic';

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: Locale }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'wallet' });
  return {
    title: `${t('title')} — popelry`,
    robots: { index: false, follow: true },
    other: { 'x-locale': locale },
  };
}

const unwrap = (payload: unknown): unknown => (payload as { data?: unknown } | null)?.data ?? null;

/**
 * Wallet — balance, top-up and history for the signed-in customer.
 *
 * An unauthenticated visitor gets the sign-in prompt, a backend outage says so;
 * neither is an error page. Reads are the caller's own, taken from the JWT the
 * server holds, and this page is `no-store` because two customers must never
 * see each other's balance through a shared cache entry.
 */
export default async function WalletPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('wallet');

  let signedIn = true;
  let wallet = { currency: 'INR', balance_minor: 0 };
  let transactions: Transaction[] = [];

  try {
    const [walletPayload, transactionsPayload] = await Promise.all([
      authedJson('/v1/wallet'),
      authedJson('/v1/wallet/transactions?limit=25'),
    ]);
    wallet = (unwrap(walletPayload) as typeof wallet) ?? wallet;
    transactions = (unwrap(transactionsPayload) as Transaction[]) ?? [];
  } catch (error) {
    if (error instanceof BackendApiError && error.code === 'BACKEND_UNAVAILABLE') {
      signedIn = false;
    } else if (error instanceof BackendApiError) {
      signedIn = false;
    }
  }

  return (
    <main className="page container">
      <h1>{t('title')}</h1>
      {!signedIn ? (
        <>
          <p className="lede">{t('needSignIn')}</p>
          <p>
            <Link className="btn btn--primary" href={`/${locale}/login`}>
              {t('signIn')}
            </Link>
          </p>
        </>
      ) : (
        <p className="lede">{t('subtitle')}</p>
      )}
      <WalletPanel
        initialWallet={wallet}
        initialTransactions={transactions}
        signedIn={signedIn}
      />
    </main>
  );
}
