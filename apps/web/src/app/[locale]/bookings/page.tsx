import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations, setRequestLocale } from 'next-intl/server';

import { BookingsList } from '@/components/bookings-list';
import { asLocale, type Locale } from '@/i18n/routing';
import type { Booking } from '@/lib/booking';
import { bookingSessionEnabled, listMyBookings } from '@/lib/booking-api';

/**
 * The customer's bookings (Stages 4 and 5).
 *
 * Dynamic, and it has to be: this page is per-customer state that changes the
 * moment a payment lands, and a cached booking list is a page that tells someone
 * their payment did not go through. `force-dynamic` states that rather than
 * leaving it to whatever the fetch cache happens to do.
 *
 * Noindex, for the same reason the shortlist page is: there is nothing here for a
 * crawler — the same URL renders a different person's bookings for every
 * requester, and marking that indexable is exactly what search engines penalise.
 */
export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: Locale }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'bookings' });
  return {
    title: `${t('title')} — popelry`,
    robots: { index: false, follow: true },
    other: { 'x-locale': locale },
  };
}

export default async function BookingsPage({
  params,
}: {
  params: Promise<{ locale: Locale }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const t = await getTranslations('bookings');
  // A real session counts here too: a signed-in customer who is told booking is
  // "switched off" is being lied to about the one thing they signed in to do.
  const enabled = await bookingSessionEnabled();

  // A failed read is shown, not swallowed. An empty list and an unreachable
  // backend look identical to a customer, and one of them is a reason to retry.
  let bookings: Booking[] = [];
  let failed = false;
  if (enabled) {
    try {
      bookings = await listMyBookings();
    } catch {
      failed = true;
    }
  }

  return (
    <main className="page container">
      <h1>{t('title')}</h1>
      <p className="lede">{t('subtitle')}</p>

      {failed ? (
        <p className="booking-panel__error" role="alert">
          {t('errorTitle')}
        </p>
      ) : null}

      <div style={{ marginTop: 'var(--space-8)' }}>
        <BookingsList bookings={bookings} enabled={enabled} />
      </div>

      {enabled && bookings.length === 0 && !failed ? (
        <p style={{ marginTop: 'var(--space-6)' }}>
          <Link className="btn btn--primary" href={`/${asLocale(locale)}/experts`}>
            {t('emptyCta')}
          </Link>
        </p>
      ) : null}
    </main>
  );
}
