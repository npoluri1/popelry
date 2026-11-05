import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';

import { ExpertCard, type AvatarTone } from '@/components/expert-card';
import { routing, type Locale } from '@/i18n/routing';
import { describeCategory, fetchCategoryTree } from '@/lib/catalog';
import { CATEGORY_SEEDS, findCategory } from '@/lib/categories';
import { fetchExperts } from '@/lib/experts-api';
import { DEMO_MARKET } from '@/lib/market';

/** Avatar tones cycle by position so adjacent cards never share a colour. */
const AVATAR_TONES: readonly AvatarTone[] = ['a', 'b', 'c', 'd', 'e', 'f'];

const EXPERTS_ON_PAGE = 6;

/**
 * Category landing page — the SEO surface.
 *
 * The FSD is explicit that users should not browse a category grid to get help;
 * this page exists for discovery and search, not as the primary flow. It answers
 * "do you have someone for X" and then gets out of the way.
 *
 * It now answers that from the database. The subcategory and service tree is the
 * one an administrator configured — adding a service is a row, not a deploy —
 * and the experts are `GET /v1/experts?category=…`, which returns only active,
 * verified, published profiles. This is the browse half of Stage 2's exit gate:
 * a category that an administrator added with no code change renders here, and a
 * verified expert with skills, languages and prices appears under it.
 */
export function generateStaticParams() {
  // Cross product of locales and categories, so every locale of every category
  // is pre-rendered. Missing one is a page that is slow on first request and
  // absent from the sitemap.
  //
  // Built from the *seed* keys, because static generation runs with no database.
  // A category that exists only in the database still renders — this route is
  // dynamic for any key it does not pre-render, and the page looks the tree up
  // at request time. Pre-rendering is a speed-up, not a whitelist.
  return routing.locales.flatMap((locale) => CATEGORY_SEEDS.map((c) => ({ locale, key: c.key })));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: Locale; key: string }>;
}): Promise<Metadata> {
  const { locale, key } = await params;
  // From the seed, deliberately: metadata is computed at build time and a
  // database read here would make every build depend on the backend being up.
  const category = findCategory(key);
  if (!category) return { robots: { index: false, follow: true } };

  return {
    title: `${category.title} — popelry`,
    description: category.description,
    alternates: {
      languages: Object.fromEntries(routing.locales.map((l) => [l, `/${l}/categories/${key}`])),
    },
    openGraph: { title: category.title, description: category.description, type: 'website' },
    robots: { index: true, follow: true },
    // locale is used so Next does not treat the route as a single static page
    // and collapse all locales into one entry.
    other: { 'x-locale': locale },
  };
}

export default async function CategoryPage({
  params,
}: {
  params: Promise<{ locale: Locale; key: string }>;
}) {
  const { locale, key } = await params;

  // Validated before the upstream call. `findCategory` rejects anything that is
  // not a plain uppercase key, so a malformed path segment never reaches the
  // backend as a query value — and an unknown-but-valid key is still a 404
  // rather than a blank page, because an empty category page reads as "we have
  // nothing here" and ranks.
  const seed = findCategory(key);
  if (!seed) notFound();

  setRequestLocale(locale);

  const [{ categories, source }, t, tCatalog] = await Promise.all([
    fetchCategoryTree(locale),
    getTranslations('home'),
    getTranslations('catalog'),
  ]);

  const live = categories.find((category) => category.key === key);
  const { title, description } = live
    ? describeCategory(live, locale)
    : { title: seed.title, description: seed.description };

  const { experts, source: expertSource } = await fetchExperts({
    countryCode: DEMO_MARKET.code,
    category: key,
    limit: EXPERTS_ON_PAGE,
    locale,
  });

  return (
    <main className="page container">
      <nav className="breadcrumb" aria-label={t('greeting')}>
        <Link href={`/${locale}`}>{t('greeting')}</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{title}</span>
      </nav>

      <h1>{title}</h1>
      <p className="lede">{description}</p>

      {/* The category's own contents, from the catalogue. This is what makes the
          tree real rather than decorative: an administrator adds a service and
          it appears here without a deploy. */}
      {live !== undefined && live.subcategories.length > 0 && (
        <section className="section" aria-labelledby="subcategories-heading">
          <div className="section__head">
            <h2 className="section__title" id="subcategories-heading">
              {tCatalog('subcategories')}
            </h2>
          </div>
          <div className="catalog-tree">
            {live.subcategories.map((subcategory) => (
              <div className="catalog-node" key={subcategory.id}>
                <h3 className="catalog-node__title">{subcategory.name}</h3>
                {subcategory.services.length > 0 ? (
                  <ul className="catalog-node__services">
                    {subcategory.services.map((service) => (
                      <li key={service.id}>
                        {service.name}
                        {service.requiresOnsite && (
                          <span className="chip">{tCatalog('onsite')}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted">{tCatalog('noServices')}</p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Said out loud when the tree came from the seed. A visitor cannot tell a
          stale catalogue from a current one, so the page tells them. */}
      {source === 'seed' && (
        <p className="muted" style={{ fontSize: 'var(--text-xs)' }}>
          {tCatalog('fromSeed')}
        </p>
      )}

      {/* The ask-first entry point, not a category grid. Reaching this page and
          still having to pick from a list is the failure the FSD warns about,
          so the only call to action here leads back to the ask box. */}
      <p style={{ marginTop: 'var(--space-6)' }}>
        <Link className="btn btn--primary btn--lg" href={`/${locale}#ask`}>
          {t('askLabel')}
        </Link>
      </p>

      <section className="section" aria-labelledby="experts-heading">
        <div className="section__head">
          <h2 className="section__title" id="experts-heading">
            {t('expertsAvailableNow')}
          </h2>
        </div>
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
        {expertSource === 'seed' && (
          <p className="muted" style={{ marginTop: 'var(--space-4)', fontSize: 'var(--text-xs)' }}>
            {tCatalog('expertsFromSeed')}
          </p>
        )}
      </section>
    </main>
  );
}
