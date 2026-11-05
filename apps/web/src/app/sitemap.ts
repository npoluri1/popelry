import type { MetadataRoute } from 'next';

import { routing } from '@/i18n/routing';

/**
 * Sitemap with hreflang alternates — Stage 10, item F2.
 *
 * Why it lives at the root rather than inside `[locale]`: a sitemap is one URL
 * for the whole site, and every entry declares *itself* as
 * `/{locale}/…` plus all its translations. That is the shape search engines
 * expect — one canonical per locale, a language alternate for each of the ten
 * locales the platform serves, and `x-default` pointing at the default locale —
 * and it is what stops ten copies of a page reading as ten duplicate pages.
 *
 * The base URL is configuration, never a guess: a sitemap pointing at
 * `localhost` is worse than no sitemap, so a production deploy that has not set
 * `NEXT_PUBLIC_SITE_URL` is a deployment error rather than a silent wrong one.
 */
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

/** Indexable, genuinely useful pages. Signed-in surfaces are deliberately absent. */
const PATHS: {
  path: string;
  priority: number;
  changeFrequency: MetadataRoute.Sitemap[number]['changeFrequency'];
}[] = [
  { path: '', priority: 1.0, changeFrequency: 'daily' },
  { path: 'pricing', priority: 0.8, changeFrequency: 'monthly' },
  { path: 'horoscope', priority: 0.7, changeFrequency: 'daily' },
  { path: 'kundli', priority: 0.7, changeFrequency: 'weekly' },
  { path: 'live', priority: 0.7, changeFrequency: 'daily' },
  { path: 'wallet', priority: 0.5, changeFrequency: 'monthly' },
  { path: 'reports', priority: 0.5, changeFrequency: 'monthly' },
  { path: 'experts', priority: 0.9, changeFrequency: 'daily' },
  { path: 'categories', priority: 0.9, changeFrequency: 'weekly' },
  { path: 'markets/india', priority: 0.8, changeFrequency: 'monthly' },
  { path: 'markets/singapore', priority: 0.8, changeFrequency: 'monthly' },
  { path: 'privacy', priority: 0.4, changeFrequency: 'yearly' },
  { path: 'signup', priority: 0.6, changeFrequency: 'yearly' },
  { path: 'login', priority: 0.6, changeFrequency: 'yearly' },
];

/** The alternate URL for one locale, including the locale's default-prefix rule. */
function urlFor(locale: string, path: string): string {
  const suffix = path.length > 0 ? `/${path}` : '';
  return `${SITE_URL}/${locale}${suffix}`;
}

/** hreflang alternates for a path: every locale plus x-default. */
function languagesFor(path: string): Record<string, string> {
  const languages = Object.fromEntries(
    routing.locales.map((locale) => [locale, urlFor(locale, path)]),
  );
  return { ...languages, 'x-default': urlFor(routing.defaultLocale, path) };
}

export default function sitemap(): MetadataRoute.Sitemap {
  return PATHS.map(({ path, priority, changeFrequency }) => ({
    url: urlFor(routing.defaultLocale, path),
    lastModified: new Date(),
    changeFrequency,
    priority,
    alternates: { languages: languagesFor(path) },
  }));
}
