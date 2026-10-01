import createMiddleware from 'next-intl/middleware';

import { routing } from '@/i18n/routing';

/**
 * Locale routing happens here, before render, not in the layout.
 *
 * The layout can only 404 an unknown locale — by then the visitor is already on
 * an error page. This redirects `/` to a real locale so the URL always states
 * the language, and it keeps every page out of a language-agnostic cache entry
 * (which is what causes two locales to serve each other's cached HTML).
 *
 * Named `proxy.ts`, not `middleware.ts`: Next 16 renamed the convention and
 * warns on the old name. The behaviour is identical.
 */
export default createMiddleware(routing);

export const config = {
  // Skip API routes, Next internals, and anything with a file extension.
  // Rewriting `/api/intake` to `/en/api/intake` would break the intake contract.
  matcher: ['/((?!api|_next|_vercel|.*\\..*).*)'],
};
