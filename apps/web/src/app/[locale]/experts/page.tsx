import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations, setRequestLocale } from 'next-intl/server';

import { ExpertCard, type AvatarTone } from '@/components/expert-card';
import { ExpertFilters } from '@/components/expert-filters';
import { routing, type Locale } from '@/i18n/routing';
import { fetchExperts } from '@/lib/experts-api';
import { DEMO_MARKET } from '@/lib/market';

/** Avatar tones cycle by position so adjacent cards never share a colour. */
const AVATAR_TONES: readonly AvatarTone[] = ['a', 'b', 'c', 'd', 'e', 'f'];

const EXPERTS_PER_PAGE = 12;

/**
 * The expert directory.
 *
 * Separate from the category pages for one reason: a category page answers "do
 * you have someone for *this*", and the directory answers "who do you have".
 * The second question is what a customer asks once they know the category, and
 * until now there was nowhere to ask it — every route on the site was either the
 * home page or a category.
 *
 * ## The filters go upstream, always
 *
 * `min_rating` and `price_max_minor` are query parameters and nothing else. This
 * page never filters the returned rows, because doing so would make the browser a
 * second authority on which experts qualify. The backend already owns that
 * judgement, and two authorities disagreeing about supply is how a customer ends
 * up looking at a grid of experts the platform would never have shown them.
 *
 * The consequence worth stating: when a filter returns nothing, the page says so
 * and points back at the ask box. It does not fall back to unfiltered results,
 * because a grid that quietly ignored the filter is a grid the customer cannot
 * trust to mean anything.
 */
export function generateStaticParams() {
  // The bare directory is pre-rendered for every locale. The filtered variants
  // are not, and that is correct: there are a great many combinations of the
  // query parameters and they are per-visitor intents, not content.
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: Locale }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return {
    title: 'Find an expert — popelry',
    description:
      'Browse verified, active experts by availability, rating and rate. Filters are applied by the expert service.',
    alternates: {
      languages: Object.fromEntries(
        routing.locales.map((l) => [l, `/${l}/experts`]),
      ),
    },
    openGraph: { title: 'Find an expert — popelry', type: 'website' },
    robots: { index: true, follow: true },
    other: { 'x-locale': locale },
  };
}

export default async function ExpertsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: Locale }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  const query = await searchParams;

  setRequestLocale(locale);

  // Read once, validated once. These three values reach the backend as query
  // parameters, and an unvalidated one from a URL is an unvalidated one all the
  // way to the API — so anything that is not a number in range is dropped here
  // rather than passed along and trusted.
  const availableNow = query['available'] === '1';
  const minRating = readNumber(query['rating'], 0, 5);
  const priceMaxMinor = readNumber(query['maxRate'], 0, 1_000_000);

  const [{ experts, source }, t, tDirectory, tHome] = await Promise.all([
    fetchExperts({
      countryCode: DEMO_MARKET.code,
      availableNow: availableNow || undefined,
      minRating: minRating ?? undefined,
      priceMaxMinor: priceMaxMinor === null ? undefined : priceMaxMinor,
      limit: EXPERTS_PER_PAGE,
      locale,
    }),
    getTranslations('experts'),
    getTranslations('directory'),
    getTranslations('home'),
  ]);

  return (
    <main className="page container">
      <nav className="breadcrumb" aria-label={t('title')}>
        <Link href={`/${locale}`}>{t('title')}</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{tDirectory('title')}</span>
      </nav>

      <h1>{tDirectory('title')}</h1>
      <p className="lede">{tDirectory('subtitle')}</p>

      <ExpertFilters
        availableNow={availableNow}
        minRating={minRating}
        priceMaxMinor={priceMaxMinor}
      />

      <section className="section" aria-labelledby="directory-results">
        <div className="section__head">
          <h2 className="section__title" id="directory-results">
            {tDirectory('results', { count: experts.length })}
          </h2>
        </div>

        {experts.length === 0 ? (
          /* An empty result is a real answer about supply, so it gets the ask box
             rather than a bare "no results". A customer who filtered down to
             nothing is telling us something we want to hear, and the best next
             step is always to describe the problem. */
          <div className="empty-state">
            <p>{tDirectory('empty')}</p>
            <p style={{ marginTop: 'var(--space-4)' }}>
              <Link className="btn btn--primary btn--lg" href={`/${locale}#ask`}>
                {tHome('askLabel')}
              </Link>
            </p>
          </div>
        ) : (
          <div className="expert-grid">
            {experts.map((expert, index) => (
              <ExpertCard
                key={expert.id}
                expert={expert}
                market={DEMO_MARKET}
                tone={AVATAR_TONES[index % AVATAR_TONES.length] ?? 'a'}
                locale={locale}
              />
            ))}
          </div>
        )}

        {source === 'seed' && (
          <p className="muted" style={{ marginTop: 'var(--space-4)', fontSize: 'var(--text-xs)' }}>
            {tDirectory('seedNotice')}
          </p>
        )}
      </section>
    </main>
  );
}

/**
 * A query parameter as a number, or `null` if it is not one in range.
 *
 * The bounds matter: `min_rating` above 5 is not a stricter filter, it is a
 * filter that can never match, and forwarding it would turn a typo into an empty
 * page with no explanation. Dropping it lets the directory behave as if the
 * parameter was never set, which is what the customer meant.
 */
function readNumber(value: string | string[] | undefined, min: number, max: number): number | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === undefined || raw.length === 0) return null;

  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return null;
  if (parsed < min || parsed > max) return null;

  return parsed;
}
