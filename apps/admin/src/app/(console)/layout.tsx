import { redirect } from 'next/navigation';

import { hasConsoleAccess } from '@/lib/admin-cookies';

/**
 * The gate over every console page — item S11.
 *
 * It runs on the server, before a single row of payout or complaint data is
 * rendered, which is the only place a gate belongs: a client-side check would
 * draw the same UI and answer the same request, and an unauthenticated visitor
 * would already have the HTML. Nothing here writes a cookie — a layout may
 * redirect but may not set — so an expired session is admitted here and rotated
 * by `adminToken()` inside the proxy route that needs it, where a write is
 * allowed and a refused rotation is handled as `NO_SESSION`.
 *
 * The route group exists so `/login` sits outside this layout. A gate in the
 * root layout would redirect the sign-in page to itself.
 */
export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  if (!(await hasConsoleAccess())) redirect('/login');
  return <>{children}</>;
}
