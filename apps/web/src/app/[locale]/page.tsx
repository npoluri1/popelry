import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { AskForm } from '@/components/ask-form';
import { CategoryCard } from '@/components/category-card';
import { ExpertCard, type AvatarTone } from '@/components/expert-card';
import {
  BoltIcon,
  ClockIcon,
  LockIcon,
  ShieldCheckIcon,
  SparkleIcon,
  UsersIcon,
} from '@/components/icons';
import { routing, type Locale } from '@/i18n/routing';
import { fetchCategoryTree } from '@/lib/catalog';
import { CATEGORY_SEEDS } from '@/lib/categories';
import { fetchExperts } from '@/lib/experts-api';
import { DEMO_MARKET } from '@/lib/market';

/**
 * The home screen is one question, then the supply behind it.
 *
 * FSD 3.1: the customer should never have to pick a category to get help. So the
 * hero is the ask box, and the category rail and expert cards sit *below* it as
 * evidence that there is real supply on the other side — not as the entry point.
 * Reordering these, or making the category grid the first thing on the page,
 * turns a problem-first product back into a directory.
 *
 * Still a server component. The hero, the rails and the cards are all static;
 * only the ask box ships JavaScript.
 */

/** Avatar tones cycle by position so adjacent cards never share a colour. */
const AVATAR_TONES: readonly AvatarTone[] = ['a', 'b', 'c', 'd', 'e', 'f'];

const HOW_STEPS = [1, 2, 3, 4] as const;

export default async function HomePage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;

  const tHero = await getTranslations('hero');
  const tCat = await getTranslations('categories');
  const tExperts = await getTranslations('experts');
  const tHow = await getTranslations('how');
  const tTrust = await getTranslations('trust');
  const tCatalog = await getTranslations('catalog');
  const tSignup = await getTranslations('signup');
  const tNav = await getTranslations('nav');

  // Both reads hit the backend and both fall back to the repository seed, so the
  // page renders in a front-end-only checkout. The calls run together: they are
  // independent, and two sequential round trips on the landing page is a slower
  // first paint for no reason.
  const [{ categories, source: catalogSource }, { experts, source: expertSource }] =
    await Promise.all([
      fetchCategoryTree(locale),
      fetchExperts({ countryCode: DEMO_MARKET.code, availableNow: true, limit: 6, locale }),
    ]);

  return (
    <main className="page" style={{ paddingBlockStart: 0 }}>
      <section className="hero">
        <div className="container hero__inner">
          <p className="hero__eyebrow">
            <SparkleIcon size={13} />
            {tHero('eyebrow')}
          </p>
          <h1 className="hero__title">
            {tHero('title')} <em>{tHero('titleAccent')}</em>
          </h1>
          <p className="hero__subtitle">{tHero('subtitle')}</p>

          {/* Counts are derived from configuration, not typed in. A marketing
              number that has to be remembered is a number that goes stale. */}
          <div className="hero__stats">
            <div>
              <div className="hero__stat-value">{categories.length}</div>
              <div className="hero__stat-label">{tHero('statCategories')}</div>
            </div>
            <div>
              <div className="hero__stat-value">{routing.locales.length}</div>
              <div className="hero__stat-label">{tHero('statLanguages')}</div>
            </div>
            <div>
              <div className="hero__stat-value">2</div>
              <div className="hero__stat-label">{tHero('statMarkets')}</div>
            </div>
          </div>
        </div>
      </section>

      {/* The ask card overlaps the hero. It is the primary action on the page,
          so it gets the highest position and the strongest surface. */}
      <div className="container">
        <section className="ask" id="ask">
          <AskForm market={DEMO_MARKET.code} />
        </section>
      </div>

      <section className="section container" id="categories">
        <div className="section__head">
          <div>
            <h2 className="section__title">{tCat('title')}</h2>
            <p className="section__subtitle">{tCat('subtitle')}</p>
          </div>
        </div>
        <div className="cat-grid">
          {/* The database tree when it answers, the seed when it does not. An
              administrator's category appears here without a deploy, which is
              the visible half of Stage 2's exit gate. */}
          {categories.map((category) => {
            const seed = CATEGORY_SEEDS.find((candidate) => candidate.key === category.key);
            return (
              <CategoryCard
                key={category.id}
                category={{
                  key: category.key,
                  title: category.name,
                  description: seed?.description ?? '',
                }}
                locale={locale}
              />
            );
          })}
        </div>
        {catalogSource === 'seed' && (
          <p className="muted" style={{ marginTop: 'var(--space-4)', fontSize: 'var(--text-xs)' }}>
            {tCatalog('fromSeed')}
          </p>
        )}
      </section>

      <section className="section container" id="experts">
        <div className="section__head">
          <div>
            <h2 className="section__title">{tExperts('title')}</h2>
            <p className="section__subtitle">{tExperts('subtitle')}</p>
          </div>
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
        {/* Said out loud rather than implied. When these came from the API they
            are real, published, verified profiles — seeded demo fixtures in this
            environment, but rows with an identity and a verification decision
            behind them. When they came from the seed they are illustrative, and
            the distinction is the difference between marketing and a lie. */}
        <p className="muted" style={{ marginTop: 'var(--space-4)', fontSize: 'var(--text-xs)' }}>
          {expertSource === 'seed' ? tExperts('seedNotice') : tExperts('apiNotice')}
        </p>
      </section>

      <section className="section container" id="how">
        <div className="section__head">
          <div>
            <h2 className="section__title">{tHow('title')}</h2>
            <p className="section__subtitle">{tHow('subtitle')}</p>
          </div>
        </div>
        <div className="steps">
          {HOW_STEPS.map((step) => (
            <div className="step" key={step}>
              <div className="step__index" aria-hidden="true">
                {step}
              </div>
              <h3 className="step__title">{tHow(`step${step}Title`)}</h3>
              <p className="step__body">{tHow(`step${step}Body`)}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="section container" id="trust">
        <div className="section__head">
          <div>
            <h2 className="section__title">{tTrust('title')}</h2>
            <p className="section__subtitle">{tTrust('subtitle')}</p>
          </div>
        </div>
        <div className="trust-strip">
          <TrustItem
            Icon={ShieldCheckIcon}
            title={tTrust('item1Title')}
            body={tTrust('item1Body')}
          />
          <TrustItem
            Icon={UsersIcon}
            title={tTrust('item2Title')}
            body={tTrust('item2Body')}
          />
          <TrustItem
            Icon={ClockIcon}
            title={tTrust('item3Title')}
            body={tTrust('item3Body')}
          />
          <TrustItem Icon={LockIcon} title={tTrust('item4Title')} body={tTrust('item4Body')} />
        </div>
      </section>

      <section className="section container">
        <div className="trust-strip" style={{ alignItems: 'center' }}>
          <div className="trust-item">
            <span className="trust-item__icon" aria-hidden="true">
              <BoltIcon size={18} />
            </span>
            <div>
              <div className="trust-item__title">{tTrust('ctaTitle')}</div>
              <div className="trust-item__body">{tTrust('ctaBody')}</div>
            </div>
          </div>
          <div>
            <a className="btn btn--primary btn--lg" href="#ask">
              <SparkleIcon size={16} />
              {tTrust('ctaAction')}
            </a>
          </div>
        </div>
      </section>

      {/* The supply-side pitch (Stage 10). The rest of the page recruits demand;
          a marketplace with no experts listed has nothing to connect a customer
          to, so the recruiting funnel gets its own band rather than hiding behind
          a footer link. The warm gradient is the human/expert signal, matching the
          amber the AI-versus-human split uses everywhere else. */}
      <section className="section container">
        <div className="recruit-band">
          <div className="recruit-band__copy">
            <p className="recruit-band__eyebrow">{tNav('becomeExpert')}</p>
            <h2 className="recruit-band__title">{tSignup('title')}</h2>
            <p className="recruit-band__body">{tSignup('subtitle')}</p>
          </div>
          <Link className="btn btn--warm btn--lg" href={`/${locale}/signup/expert`}>
            <SparkleIcon size={16} />
            {tNav('becomeExpert')}
          </Link>
        </div>
      </section>
    </main>
  );
}

function TrustItem({
  Icon,
  title,
  body,
}: {
  Icon: typeof ShieldCheckIcon;
  title: string;
  body: string;
}) {
  return (
    <div className="trust-item">
      <span className="trust-item__icon" aria-hidden="true">
        <Icon size={18} />
      </span>
      <div>
        <div className="trust-item__title">{title}</div>
        <div className="trust-item__body">{body}</div>
      </div>
    </div>
  );
}
