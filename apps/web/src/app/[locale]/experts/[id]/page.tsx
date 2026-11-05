import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations, setRequestLocale } from 'next-intl/server';

import { BookingPanel } from '@/components/booking-panel';
import { EstimateLine } from '@/components/estimate-line';
import { ExpertProfileView } from '@/components/expert-profile-view';
import { asLocale, routing, type Locale } from '@/i18n/routing';
import { EXPERT_SEEDS, skillLabel } from '@/lib/experts';
import {
  fetchExpertAvailability,
  fetchExpertProfile,
  nextAvailableSlots,
  type AvailabilitySlot,
  type ExpertProfile,
  type ProfileSource,
} from '@/lib/expert-profile';
import { bookingSessionEnabled } from '@/lib/booking-api';
import { fetchEstimate } from '@/lib/pricing';

/**
 * The expert profile page.
 *
 * This is the first route that calls `GET /v1/experts/{id}` and
 * `GET /v1/experts/{id}/availability` — two endpoints that have been in the
 * contract since Stage 2 and that nothing in the codebase called. The profile was
 * always going to be the thing that called them; what was missing was everything
 * that makes a profile worth a page, which is the availability and the trust
 * breakdown.
 *
 * ## Not pre-rendered, on purpose
 *
 * There is no `generateStaticParams` here. A profile is a person whose
 * availability, verification status and trust score all change without notice, and
 * a statically generated profile page is a page that says "Available now" to
 * someone who was last available three weeks ago. The route is dynamic, revalidated
 * on a short window inside the fetch, and the honesty of a marketplace depends on
 * those two facts not being stale.
 *
 * The cost is real — this page is slower to serve than a category page — and it is
 * the right trade. A fast page that lies about availability is worse than a slower
 * one that does not.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: Locale; id: string }>;
}): Promise<Metadata> {
  const { locale, id } = await params;
  const t = await getTranslations({ locale, namespace: 'profile' });

  const { profile } = await fetchExpertProfile(id, { locale });

  // A profile that could not be resolved has no metadata worth indexing, and
  // saying so is better than emitting a title that says "Expert" for every
  // unknown id in the world.
  if (profile === null) {
    return { title: t('back'), robots: { index: false, follow: true } };
  }

  const title = `${profile.name} — popelry`;
  const description =
    profile.headline.length > 0
      ? profile.headline
      : `${profile.name}, a verified expert on popelry.`;

  return {
    title,
    description,
    alternates: {
      languages: Object.fromEntries(
        routing.locales.map((l) => [l, `/${l}/experts/${id}`]),
      ),
    },
    openGraph: { title, description, type: 'profile' },
    // Only a real profile from the API is indexable. The seed fallback is
    // illustrative content built from fictional people, and indexing it would put
    // names in search results that no expert can claim and no customer can book.
    // This distinction is the whole reason `source` is threaded through.
    robots: { index: false, follow: true },
    other: { 'x-locale': locale, 'x-profile-source': profile.id === id ? 'resolved' : 'missing' },
  };
}

export default async function ExpertProfilePage({
  params,
}: {
  params: Promise<{ locale: Locale; id: string }>;
}) {
  const { locale, id } = await params;
  setRequestLocale(locale);

  const [tProfile, tShortlist, tExpert, bookingEnabled] = await Promise.all([
    getTranslations('profile'),
    getTranslations('shortlist'),
    getTranslations('expert'),
    // Session-aware: a signed-in customer can book even where the dev seam is off.
    bookingSessionEnabled(),
  ]);

  // Both fetches in parallel. They are independent — one is the profile, the other
  // the windows — and serialising them would double the page's load time for no
  // reason.
  const [profileResult, availability, estimate] = await Promise.all([
    fetchExpertProfile(id, { locale }),
    fetchExpertAvailability(id),
    // A default 30-minute estimate (E1). The booking sheet will refetch with the
    // customer's chosen duration; the rate is server-resolved here either way.
    fetchEstimate(id, 30, locale),
  ]);

  const profile: ExpertProfile | null = profileResult.profile;
  const source: ProfileSource = profileResult.source;

  if (profile === null) {
    // A 404 rather than an empty profile page. An expert who does not exist is
    // not a degraded view of an expert, and rendering a blank shell for a mistyped
    // URL teaches the customer nothing about whether the id was wrong.
    return (
      <main className="page container">
        <div className="empty-state">
          <p>{tProfile('back')}</p>
          <p style={{ marginTop: 'var(--space-4)' }}>
            <Link className="btn btn--primary" href={`/${asLocale(locale)}/experts`}>
              {tShortlist('emptyCta')}
            </Link>
          </p>
        </div>
      </main>
    );
  }

  const slots = nextAvailableSlots(availability as readonly AvailabilitySlot[]);
  const fallback = EXPERT_SEEDS.find((seed) => seed.id === profile.id);

  // Skill labels are resolved on the server into a plain key→label map. The
  // lookup function itself cannot cross the server→client boundary — React
  // Server Components refuse function props that are not server actions — and
  // serialising the answers rather than the function keeps the client free to
  // render without a second copy of the taxonomy.
  const skillLabels = Object.fromEntries(profile.skills.map((key) => [key, skillLabel(key)]));

  return (
    <main className="page container">
      <nav className="breadcrumb" aria-label={tProfile('back')}>
        <Link href={`/${asLocale(locale)}/experts`}>{tProfile('back')}</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{profile.name}</span>
      </nav>

      {/* The quote, before the customer commits. Server-resolved and display-only;
          the booking re-prices, so this can never become the charge by accident. */}
      {estimate !== null ? (
        <EstimateLine
          estimate={estimate}
          label={tProfile('estimate', { minutes: estimate.quantity })}
          locale={locale}
        />
      ) : null}

      <ExpertProfileView
        profile={profile}
        source={source}
        slots={slots}
        rateLabel={tExpert('perMinute')}
        connectLabel={tProfile('connect')}
        connectWhy={tProfile('connectWhy')}
        labels={{
          availableNow: tExpert('availableNow'),
          bookAhead: tExpert('bookAhead'),
          sessions: tExpert('completedSessions'),
          responseRate: tExpert('responseRate'),
          repeatRate: tExpert('repeatCustomers'),
          cancellationRate: tExpert('cancellationRate'),
          trust: tProfile('trust'),
          about: tProfile('about'),
          languages: tProfile('languages'),
          skills: tProfile('skills'),
          experience: tProfile('experience'),
          nextSlots: tProfile('nextSlots'),
          noSlots: tProfile('noSlots'),
          noSlotsShort: tProfile('noSlotsShort'),
          slotsFromServer: tProfile('slotsFromServer'),
          seedNotice: tProfile('seedNotice'),
          apiNotice: tProfile('apiNotice'),
          years: tProfile('years', { count: profile.experienceYears ?? 0 }),
          verified: tExpert('verified'),
        }}
        skillLabels={skillLabels}
        fallbackHeadline={fallback?.headline}
      />

      {/* Stages 4 and 5, from the profile. Rendered even when the local booking
          seam is off, so the page states why booking is unavailable instead of
          silently omitting the one action a customer came here to take. */}
      <div style={{ marginTop: 'var(--space-8)' }}>
        <BookingPanel
          expertId={profile.id}
          expertName={profile.name}
          enabled={bookingEnabled}
          initialEstimate={estimate}
        />
      </div>
    </main>
  );
}
