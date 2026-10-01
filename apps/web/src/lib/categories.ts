/**
 * Build-time category list.
 *
 * The authoritative list lives in the database (`category` table) and is served
 * by the backend. This file exists because `generateStaticParams` runs at build
 * time with no database access — static generation needs the key set up front.
 *
 * So: this is a seed, and it must not become the source of truth. The two must
 * agree, and a mismatch means a real category 404s in production. The check that
 * keeps them honest belongs in CI against a database fixture, not here.
 */

export type CategorySeed = {
  key: string;
  /** Filled from the database in production; a stable English label for the build. */
  title: string;
  description: string;
};

export const CATEGORY_SEEDS: readonly CategorySeed[] = [
  {
    key: 'AI_TECHNOLOGY',
    title: 'AI & Technology',
    description:
      'Get help with artificial intelligence, software, apps, devices, and technical problems from verified experts.',
  },
  {
    key: 'CAREER_EDUCATION',
    title: 'Career & Education',
    description:
      'Career guidance, admissions, study help, and academic support from qualified experts and tutors.',
  },
  {
    key: 'AUTO',
    title: 'Auto',
    description:
      'Vehicle diagnostics, repairs, maintenance, and roadside help from experienced automotive experts.',
  },
  {
    key: 'HOME_SERVICES',
    title: 'Home Services',
    description:
      'Plumbing, electrical, cleaning, appliance repair, and home maintenance from local professionals.',
  },
  {
    // Seeded in Flyway V1 even though it is a Wave 3 category, so it is listed
    // here too. A key that exists in the database and not in this file is a
    // category that 404s. Launch order is a wave decision, not a schema one.
    key: 'FASHION_INTERIOR',
    title: 'Fashion & Interior',
    description:
      'Personal styling, wedding styling, personal shopping, and interior design from vetted designers.',
  },
] as const;

/** Uppercase, underscore-delimited keys. Category keys are DB enums, not slugs. */
const CATEGORY_KEY_PATTERN = /^[A-Z0-9_]+$/;

export function findCategory(key: string): CategorySeed | undefined {
  // Reject anything that is not a plain key. These strings reach the backend as
  // path segments, and an unvalidated value in a query is how injection bugs
  // start. Unknown-but-valid keys 404 below; malformed ones never get that far.
  if (!CATEGORY_KEY_PATTERN.test(key)) return undefined;
  return CATEGORY_SEEDS.find((c) => c.key === key);
}
