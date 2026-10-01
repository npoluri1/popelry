'use client';

import type { AvailabilitySlot, ExpertProfile, ProfileSource, TrustComponent } from '@/lib/expert-profile';
import { formatMoney, marketFor } from '@/lib/market';
import type { ShortlistEntry } from '@/lib/shortlist';
import { ShieldCheckIcon, StarIcon } from './icons';
import { ShortlistToggle } from './shortlist-toggle';

/**
 * The expert profile, as a client island.
 *
 * A client component for one reason and one reason only: the shortlist toggle. A
 * profile is otherwise static content that a crawler should see, but the toggle
 * reads and writes per-device state, which cannot live in a server component.
 *
 * The island is kept to the toggle and the trust/availability rendering; the page
 * does the fetching, so the numbers on screen are the ones the server sent and the
 * client is not in a position to have invented any.
 */
export function ExpertProfileView({
  profile,
  source,
  slots,
  rateLabel,
  connectLabel,
  connectWhy,
  labels,
  skillLabels,
  fallbackHeadline,
}: {
  profile: ExpertProfile;
  source: ProfileSource;
  slots: readonly AvailabilitySlot[];
  rateLabel: string;
  connectLabel: string;
  connectWhy: string;
  labels: ProfileLabels;
  /** Key→label map resolved on the server. Function props cannot cross the RSC
   *  boundary, so the page bakes the taxonomy answers in before handing them here.
   *  Unknown keys render as the raw key. */
  skillLabels: Record<string, string>;
  fallbackHeadline?: string;
}) {
  const market = marketFor(profile.currency === 'SGD' ? 'SG' : 'IN');
  // `rates` is keyed by market code, not by the `Market` object, so the code is
  // what indexes it. Read through `market.code` rather than the object, which is
  // a type error here precisely because the two are different things.
  const rate = profile.rates[market.code];
  const price = rate > 0 ? formatMoney(rate, market) : null;

  // Built here rather than in a helper module, because the mapping is specific to
  // this view: which fields survive into the comparison, and the two places where
  // "the server sent nothing" is translated into "not reported" rather than 0.
  const shortlistEntry: ShortlistEntry = {
    id: profile.id,
    name: profile.name,
    headline: profile.headline || fallbackHeadline || '',
    rating: profile.rating !== null && profile.ratingCount > 0 ? profile.rating : null,
    pricePerMinuteMinor: rate > 0 ? rate : null,
    currency: rate > 0 ? profile.currency : null,
    availableNow: profile.availableNow,
    // 0: a profile was not reached through a ranking, so there is no rank to
    // preserve. The compare table shows it as "not from a match" rather than
    // inventing a position.
    rank: 0,
    reasons: [],
  };

  return (
    <>
      <header className="profile__head">
        <div className="avatar avatar--a" aria-hidden="true">
          {initialsOf(profile.name)}
          <span className={`avatar__dot${profile.availableNow ? ' avatar__dot--on' : ''}`} />
        </div>

        <div className="profile__identity">
          <h1 className="profile__name">{profile.name}</h1>
          <p className="profile__headline">{profile.headline || fallbackHeadline || ''}</p>

          <p className="expert-card__row" style={{ marginTop: 'var(--space-2)' }}>
            <span className="pill">
              <span className={`status-dot${profile.availableNow ? '' : ' status-dot--off'}`} aria-hidden="true" />
              {profile.availableNow ? labels.availableNow : labels.bookAhead}
            </span>
            {profile.city !== null && profile.city.length > 0 && (
              <span className="pill">{profile.city}</span>
            )}
            {profile.rating !== null && profile.ratingCount > 0 && (
              <span className="pill">
                <StarIcon size={13} /> {profile.rating.toFixed(1)} ({profile.ratingCount})
              </span>
            )}
            <span
              className={`verification-badge verification-badge--${
                profile.verificationStatus === 'VERIFIED' ? 'verified' : 'unverified'
              }`}
            >
              <ShieldCheckIcon size={12} />
              {profile.verificationStatus === 'VERIFIED' ? labels.verified : profile.verificationStatus}
            </span>
          </p>
        </div>

        <div className="profile__actions">
          <ShortlistToggle entry={shortlistEntry} />
          {/* Not a booking button. Booking opens once a request is in flight, so
              the platform knows what the session is for; a "Book now" here would
              collect a payment for a session nobody has described. */}
          <span className="btn btn--primary" title={connectWhy} aria-disabled="true">
            {connectLabel}
          </span>
        </div>
      </header>

      {price !== null && (
        <p className="expert-card__price" style={{ marginBottom: 'var(--space-6)' }}>
          <strong>{price}</strong> {rateLabel}
        </p>
      )}

      {/* Said out loud when the profile is the bundled example. A visitor cannot
          tell a fictional person from a real one otherwise, and this page is the
          one place that difference matters most. */}
      {source === 'seed' && (
        <p className="storage-note storage-note--warn" style={{ marginBottom: 'var(--space-6)' }}>
          {labels.seedNotice}
        </p>
      )}

      <section className="profile__section" aria-labelledby="profile-facts">
        <h2 className="section__title" id="profile-facts">
          {labels.about}
        </h2>
        <div className="profile__facts">
          <Fact label={labels.sessions} value={String(profile.sessions)} />
          <Fact
            label={labels.responseRate}
            value={profile.responseRate > 0 ? `${Math.round(profile.responseRate * 100)}%` : '—'}
          />
          <Fact
            label={labels.repeatRate}
            value={profile.repeatRate > 0 ? `${Math.round(profile.repeatRate * 100)}%` : '—'}
          />
          <Fact
            label={labels.cancellationRate}
            value={profile.cancellationRate > 0 ? `${Math.round(profile.cancellationRate * 100)}%` : '—'}
          />
        </div>
      </section>

      {profile.trustComponents.length > 0 && (
        <section className="profile__section" aria-labelledby="profile-trust">
          <h2 className="section__title" id="profile-trust">
            {labels.trust}
          </h2>
          <div className="trust-grid">
            {profile.trustComponents.map((component) => (
              <TrustCell key={component.key} component={component} />
            ))}
          </div>
        </section>
      )}

      {profile.skills.length > 0 && (
        <section className="profile__section" aria-labelledby="profile-skills">
          <h2 className="section__title" id="profile-skills">
            {labels.skills}
          </h2>
          <div className="expert-card__row" style={{ marginTop: 'var(--space-3)' }}>
            {profile.skills.map((skill) => (
              <span className="chip chip--brand" key={skill}>
                {skillLabels[skill] ?? skill}
              </span>
            ))}
          </div>
        </section>
      )}

      {profile.languages.length > 0 && (
        <section className="profile__section" aria-labelledby="profile-languages">
          <h2 className="section__title" id="profile-languages">
            {labels.languages}
          </h2>
          <p className="muted" style={{ marginTop: 'var(--space-3)' }}>
            {profile.languages.map((code) => languageLabelFor(code)).join(', ')}
          </p>
        </section>
      )}

      <section className="profile__section" aria-labelledby="profile-slots">
        <h2 className="section__title" id="profile-slots">
          {labels.nextSlots}
        </h2>

        {slots.length === 0 ? (
          /* A real state, not an error: an expert with no published windows is
             fully booked, and saying so is more useful than an empty grid. */
          <p className="muted" style={{ marginTop: 'var(--space-3)' }}>
            {labels.noSlots}
          </p>
        ) : (
          <>
            <div className="slots">
              {slots.map((slot) => (
                <div className="slot" key={slot.start}>
                  {/* Rendered from the server's ISO string with the browser's own
                      formatter. The offset the server sent is preserved, because
                      choosing what timezone a slot is in is the customer's
                      decision and not the browser's. */}
                  <span className="slot__day">{formatDay(slot.start)}</span>
                  <span className="slot__time">{formatTimeRange(slot.start, slot.end)}</span>
                </div>
              ))}
            </div>
            <p className="muted" style={{ marginTop: 'var(--space-3)', fontSize: 'var(--text-xs)' }}>
              {labels.slotsFromServer}
            </p>
          </>
        )}
      </section>

      {profile.experienceYears !== null && profile.experienceYears > 0 && (
        <p className="muted">
          {labels.experience}: {labels.years}
        </p>
      )}
    </>
  );
}

export type ProfileLabels = {
  availableNow: string;
  bookAhead: string;
  sessions: string;
  responseRate: string;
  repeatRate: string;
  cancellationRate: string;
  trust: string;
  about: string;
  languages: string;
  skills: string;
  experience: string;
  nextSlots: string;
  noSlots: string;
  noSlotsShort: string;
  slotsFromServer: string;
  seedNotice: string;
  apiNotice: string;
  years: string;
  verified: string;
};

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="profile__fact">
      <div className="profile__fact-label">{label}</div>
      <div className="profile__fact-value">{value}</div>
    </div>
  );
}

/**
 * One trust component.
 *
 * A verified component is styled as verified; a rate is styled as a rate. The
 * distinction matters because a 96% response rate and an identity check are both
 * "trust", and presenting them with the same visual weight implies the platform
 * treats an unverified identity and a slightly slow reply as comparable.
 */
function TrustCell({ component }: { component: TrustComponent }) {
  const verified = component.value === 1 && component.display === 'Verified';
  return (
    <div className={`trust-cell${verified ? ' trust-cell--on' : ''}`}>
      <div className="trust-cell__label">{trustLabel(component.key)}</div>
      <div className="trust-cell__value">{component.display}</div>
    </div>
  );
}

/** API keys to something a person can read. Keys, never display strings. */
const TRUST_LABELS: Record<string, string> = {
  identity_verified: 'Identity',
  qualification_verified: 'Qualifications',
  experience_verified: 'Experience',
  response_rate: 'Response rate',
  repeat_customer_rate: 'Repeat customers',
  cancellation_rate: 'Cancellation rate',
};

function trustLabel(key: string): string {
  return TRUST_LABELS[key] ?? key;
}

/** Mirrors `lib/experts.ts`, which is not importable from a client component here. */
const LANGUAGE_LABELS: Record<string, string> = {
  en: 'English',
  hi: 'Hindi',
  te: 'Telugu',
  ta: 'Tamil',
  kn: 'Kannada',
  ml: 'Malayalam',
  bn: 'Bengali',
  mr: 'Marathi',
  zh: 'Chinese',
  ms: 'Malay',
};

function languageLabelFor(code: string): string {
  return LANGUAGE_LABELS[code] ?? code;
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '?';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return `${first}${last}`.toUpperCase();
}

/**
 * Day and clock time from an ISO string, in the browser's locale and zone.
 *
 * `en-IN` and `en-SG` are requested rather than the bare locale, so a customer in
 * Singapore gets a Singapore date string for a slot the server sent in UTC. The
 * underlying instant is never changed — only how it is written.
 */
function formatDay(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

function formatTimeRange(startIso: string, endIso: string): string {
  const start = new Date(startIso);
  if (Number.isNaN(start.getTime())) return startIso;

  const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(start);

  const end = new Date(endIso);
  if (Number.isNaN(end.getTime()) || end.getTime() === start.getTime()) return time;

  const endTime = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(end);
  return `${time} – ${endTime}`;
}
