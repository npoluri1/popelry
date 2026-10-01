import type { AbstractIntlMessages } from 'next-intl';
import { getRequestConfig } from 'next-intl/server';

import { routing } from './routing';

/**
 * Resolve the active locale and load its message catalogue.
 *
 * The locale list is imported from `routing` rather than repeated here. A second
 * copy of the list is a second thing to forget to update, and forgetting it
 * means a new language 404s only in production.
 */
export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;

  // Always a string, never `undefined`. Fall back to English rather than
  // rendering raw keys: a missing translation should degrade to readable
  // English, not to `category.home_services`.
  const isKnown = (routing.locales as readonly string[]).includes(requested ?? '');
  const locale: string = isKnown ? (requested as string) : routing.defaultLocale;

  let messages: AbstractIntlMessages;
  try {
    messages = (await import(`../messages/${locale}.json`)).default;
  } catch {
    // A locale in `routing.locales` with no catalogue would otherwise throw at
    // request time and take the page down. Serving English is a degraded page;
    // throwing is a 500.
    messages = (await import(`../messages/${routing.defaultLocale}.json`)).default;
  }

  return { locale, messages };
});
