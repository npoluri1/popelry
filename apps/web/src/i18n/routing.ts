import { defineRouting } from 'next-intl/routing';

/**
 * Locales match `languages` seeded in V1 and configured per country in
 * `country_config.languages`.
 *
 * India activates 8, Singapore 4. The overlap (en, ta) is why the locale set is
 * a union rather than a per-country list — the same URL must resolve for a
 * Telugu customer in Singapore and one in Hyderabad.
 */
export const routing = defineRouting({
  locales: ['en', 'hi', 'te', 'ta', 'kn', 'ml', 'bn', 'mr', 'zh', 'ms'],
  defaultLocale: 'en',
  localePrefix: 'always',
  // Translation keys, never display strings.
  localeDetection: true,
});

export type Locale = (typeof routing.locales)[number];

/**
 * Narrows a runtime locale string to a `Locale`.
 *
 * `useLocale()` from next-intl returns `string`, but Next's typed routes need the
 * literal union to check a link against the real route tree — a bare `string`
 * makes every locale-prefixed link a type error, which is the typed-routes
 * check doing its job by refusing to guess. The layout already 404s an unknown
 * locale, so by the time any of these components render the value is one of the
 * ten; the fallback is here so the function is total rather than because the
 * case is expected.
 */
export function asLocale(value: string): Locale {
  return (routing.locales as readonly string[]).includes(value) ? (value as Locale) : routing.defaultLocale;
}
