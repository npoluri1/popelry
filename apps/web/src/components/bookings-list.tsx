'use client';

import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { formatInstant, nextActions, type Booking, type BookingAction } from '@/lib/booking';
import { formatMinor } from '@/lib/pricing';

/**
 * The customer's bookings, with only the actions the server would accept.
 *
 * A client island because the buttons mutate and then need the page to re-render
 * from the server — `router.refresh()` re-asks the backend and the state shown is
 * always the state the server reported, never a state the browser advanced
 * optimistically. Optimistic state here would show "Completed" for a completion
 * the server refused, which is the one lie a booking screen cannot afford.
 */

export function BookingsList({
  bookings,
  enabled,
}: {
  bookings: readonly Booking[];
  enabled: boolean;
}) {
  const t = useTranslations('bookings');
  const tBooking = useTranslations('booking');
  const locale = useLocale();
  const router = useRouter();

  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!enabled) {
    return (
      <div className="empty-state">
        <p>{t('disabledLead')}</p>
        <p className="muted">{t('disabledHint')}</p>
      </div>
    );
  }

  if (bookings.length === 0) {
    return (
      <div className="empty-state">
        <p>{t('empty')}</p>
      </div>
    );
  }

  const act = async (booking: Booking, action: BookingAction) => {
    setPending(`${booking.id}:${action}`);
    setError(null);
    try {
      const response = await fetch(`/api/bookings/${encodeURIComponent(booking.id)}/actions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      if (!response.ok) {
        const payload: unknown = await response.json();
        const message = (payload as { error?: { message?: string } }).error?.message;
        setError(message ?? t('errorTitle'));
        return;
      }
      // Re-read from the server rather than trusting the optimistic result.
      router.refresh();
    } catch {
      setError(t('errorTitle'));
    } finally {
      setPending(null);
    }
  };

  return (
    <>
      {error !== null ? (
        <p className="booking-panel__error" role="alert">
          {error}
        </p>
      ) : null}

      <ul className="bookings">
        {bookings.map((booking) => {
          const actions = nextActions(booking);
          return (
            <li key={booking.id} className="booking-card">
              <div className="booking-card__head">
                <span className={`badge badge--${booking.state.toLowerCase()}`}>
                  {tBooking(`state.${booking.state}`)}
                </span>
                <span className="muted">{tBooking(booking.consultationType.toLowerCase())}</span>
              </div>

              <dl className="booking-card__meta">
                <div>
                  <dt>{t('reference')}</dt>
                  <dd>{booking.id.slice(0, 8)}</dd>
                </div>
                <div>
                  <dt>{t('rate')}</dt>
                  <dd>
                    {booking.unitPriceMinor > 0
                      ? formatMinor(booking.unitPriceMinor, booking.currency, locale)
                      : t('rateUnknown')}
                  </dd>
                </div>
                <div>
                  <dt>{t('opened')}</dt>
                  <dd>{formatInstant(booking.createdAt, locale) || t('unknown')}</dd>
                </div>
              </dl>

              {booking.payment !== null ? (
                <p className="muted booking-card__paid">
                  {t('charged', {
                    amount: formatMinor(booking.payment.amountMinor, booking.payment.currency, locale),
                  })}
                </p>
              ) : null}

              {actions.length > 0 ? (
                <div className="booking-card__actions">
                  {actions.map((action) => {
                    const key = `${booking.id}:${action}`;
                    return (
                      <button
                        key={action}
                        type="button"
                        className={action === 'cancel' ? 'btn' : 'btn btn--primary'}
                        disabled={pending !== null}
                        onClick={() => act(booking, action)}
                      >
                        {pending === key ? t(`action.${action}Pending`) : t(`action.${action}`)}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </>
  );
}
