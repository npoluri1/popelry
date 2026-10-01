'use client';

import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import type { Booking } from '@/lib/booking';
import { formatMinor, type PriceEstimate } from '@/lib/pricing';

/**
 * Book and pay, from the expert profile (Stages 4 and 5).
 *
 * Two steps on purpose, because the platform has two: creating a booking makes a
 * promise, and paying for it is a separate, server-driven act. Collapsing them
 * into one button would hide the state the customer most needs to see — that a
 * booking exists and is *awaiting payment* — and would make a failed charge look
 * like a failed booking.
 *
 * The client sends intent and renders what comes back. It does not compute the
 * amount, decide that a transition is legal, or advance a state on its own.
 *
 * When the local booking seam is off, the panel says so rather than rendering
 * controls that would 404.
 */

const CONSULTATION_TYPES = ['CHAT', 'AUDIO', 'VIDEO'] as const;
const DURATIONS = [15, 30, 45, 60] as const;

type Phase = 'idle' | 'creating' | 'created' | 'paying' | 'paid';

export function BookingPanel({
  expertId,
  expertName,
  enabled,
  initialEstimate,
}: {
  expertId: string;
  expertName: string;
  enabled: boolean;
  initialEstimate: PriceEstimate | null;
}) {
  const t = useTranslations('bookPanel');
  const locale = useLocale();
  const router = useRouter();

  const [consultationType, setConsultationType] = useState<(typeof CONSULTATION_TYPES)[number]>('CHAT');
  const [minutes, setMinutes] = useState<number>(30);
  const [estimate, setEstimate] = useState<PriceEstimate | null>(initialEstimate);
  const [description, setDescription] = useState('');
  const [phase, setPhase] = useState<Phase>('idle');
  const [booking, setBooking] = useState<Booking | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Re-price when the duration changes. The server resolves it; this only asks.
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;

    const load = async () => {
      try {
        const response = await fetch(
          `/api/estimate?expert_id=${encodeURIComponent(expertId)}&minutes=${minutes}`,
          { cache: 'no-store' },
        );
        if (!response.ok) return;
        const payload: unknown = await response.json();
        const data = (payload as { estimate?: PriceEstimate }).estimate ?? null;
        if (!cancelled) setEstimate(data);
      } catch {
        // The estimator is an enhancement. Losing it must not break booking.
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [enabled, expertId, minutes]);

  if (!enabled) {
    return (
      <section className="booking-panel" aria-labelledby="booking-panel-title">
        <h2 id="booking-panel-title">{t('disabledTitle')}</h2>
        <p className="lede">{t('disabledLead')}</p>
        <p className="muted">{t('disabledHint')}</p>
      </section>
    );
  }

  const createBooking = async () => {
    setPhase('creating');
    setError(null);
    try {
      const response = await fetch('/api/bookings', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          expert_id: expertId,
          consultation_type: consultationType,
          problem_description: description,
        }),
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        const message = (payload as { error?: { message?: string } }).error?.message;
        setError(message ?? t('errorTitle'));
        setPhase('idle');
        return;
      }
      setBooking((payload as { booking: Booking }).booking);
      setPhase('created');
    } catch {
      setError(t('errorTitle'));
      setPhase('idle');
    }
  };

  const pay = async () => {
    if (booking === null) return;
    setPhase('paying');
    setError(null);
    try {
      const response = await fetch(`/api/bookings/${encodeURIComponent(booking.id)}/actions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'pay' }),
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        const message = (payload as { error?: { message?: string } }).error?.message;
        setError(message ?? t('errorTitle'));
        setPhase('created');
        return;
      }
      setBooking((payload as { booking: Booking }).booking);
      setPhase('paid');
    } catch {
      setError(t('errorTitle'));
      setPhase('created');
    }
  };

  const busy = phase === 'creating' || phase === 'paying';

  return (
    <section className="booking-panel" aria-labelledby="booking-panel-title">
      <h2 id="booking-panel-title">{t('title')}</h2>
      <p className="lede">{t('lead', { expert: expertName })}</p>

      {phase === 'idle' || phase === 'creating' ? (
        <>
          <fieldset className="booking-panel__group" disabled={busy}>
            <legend>{t('typeLabel')}</legend>
            <div className="booking-panel__choices">
              {CONSULTATION_TYPES.map((type) => (
                <label key={type} className="booking-panel__choice">
                  <input
                    type="radio"
                    name="consultation-type"
                    value={type}
                    checked={consultationType === type}
                    onChange={() => setConsultationType(type)}
                  />
                  <span>{t(`type.${type}`)}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <label className="booking-panel__field">
            <span>{t('minutesLabel')}</span>
            <select
              value={minutes}
              disabled={busy}
              onChange={(event) => setMinutes(Number(event.target.value))}
            >
              {DURATIONS.map((value) => (
                <option key={value} value={value}>
                  {t('minutesOption', { count: value })}
                </option>
              ))}
            </select>
          </label>

          {/* E1, refreshed from the server whenever the duration changes. */}
          <p className="booking-panel__estimate">
            <span>{t('estimateLabel', { minutes })}</span>{' '}
            <strong>
              {estimate === null
                ? t('estimateUnavailable')
                : formatMinor(estimate.totalMinor, estimate.currency, locale)}
            </strong>
          </p>

          <label className="booking-panel__field">
            <span>{t('problemLabel')}</span>
            <textarea
              value={description}
              rows={3}
              maxLength={2000}
              disabled={busy}
              placeholder={t('problemPlaceholder')}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>

          <button type="button" className="btn btn--primary" disabled={busy} onClick={createBooking}>
            {phase === 'creating' ? t('submitting') : t('submit')}
          </button>
        </>
      ) : null}

      {booking !== null && (phase === 'created' || phase === 'paying' || phase === 'paid') ? (
        <div className="booking-panel__result">
          <p>
            <strong>{phase === 'paid' ? t('paidTitle') : t('createdTitle')}</strong>
          </p>
          <p className="muted">
            {t('createdLead', { id: booking.id.slice(0, 8), state: t(`state.${booking.state}`) })}
          </p>

          {phase === 'paid' ? (
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => router.push(`/${locale}/bookings`)}
            >
              {t('viewBookings')}
            </button>
          ) : (
            <>
              <p className="muted">{t('payHint')}</p>
              <button type="button" className="btn btn--primary" disabled={busy} onClick={pay}>
                {phase === 'paying'
                  ? t('paying')
                  : t('pay', {
                      amount: formatMinor(booking.unitPriceMinor, booking.currency, locale),
                    })}
              </button>
            </>
          )}
        </div>
      ) : null}

      {error !== null ? (
        <p className="booking-panel__error" role="alert">
          {error}
        </p>
      ) : null}

      <p className="muted booking-panel__note">{t('simulatedNote')}</p>
    </section>
  );
}
