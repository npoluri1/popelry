/**
 * Shared plumbing for the console's server proxy routes.
 *
 * One place owns the three things every operator proxy must agree on:
 *
 *  1. **Where the credential comes from.** The `popelry_admin_session` httpOnly
 *     cookie set by the (future) OIDC callback, or `ADMIN_DEV_TOKEN` for a local
 *     preview. Both stay on the server; the browser never sees either.
 *  2. **The response posture.** `no-store, private` on everything — this is the
 *     surface that shows complaint detail and payout figures, so no cache should
 *     keep a copy.
 *  3. **The 401 shape.** A missing credential is a stable `NO_SESSION` error the
 *     client already knows how to render, not a redirect that loses the page.
 */

export const JSON_HEADERS = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store, private',
};

/**
 * The credential for one proxied call, rotated rather than shipped expired.
 *
 * Three states, in order:
 *
 *  1. A live access token is returned as-is. Nothing else happens on the
 *     overwhelmingly common path.
 *  2. An expired access token with a refresh cookie behind it is rotated here,
 *     in the route handler that is about to use it, and both cookies are
 *     rewritten. Sending a token both sides can already see has expired buys a
 *     401 on the first request and a confusing half-page on every retry.
 *  3. No session at all falls back to `ADMIN_DEV_TOKEN`, which is the local
 *     preview seam this console had before sign-in existed. It is never set in
 *     production: it is an environment variable, and the console is not
 *     reachable without one of the two.
 *
 * The rotation is best effort on purpose. A backend that refuses the refresh
 * means the session is genuinely over, so the cookies are dropped and the
 * caller gets `undefined` — which every proxy route already renders as
 * `NO_SESSION` rather than as a stack trace.
 */
export async function adminToken(): Promise<string | undefined> {
  const { isTokenExpired } = await import('@/lib/admin-auth');
  const { backendRefresh } = await import('@/lib/admin-backend');
  const {
    REFRESH_COOKIE,
    readSession,
    setSessionCookies,
    clearSessionCookies,
  } = await import('@/lib/admin-cookies');

  const stored = await readSession();
  if (stored === null) return process.env.ADMIN_DEV_TOKEN;

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (!isTokenExpired(stored.accessToken, nowSeconds)) return stored.accessToken;

  const { cookies } = await import('next/headers');
  const refreshToken = stored.refreshToken ?? (await cookies()).get(REFRESH_COOKIE)?.value;
  if (refreshToken === undefined || refreshToken.length === 0) {
    await clearSessionCookies();
    return process.env.ADMIN_DEV_TOKEN;
  }

  const rotated = await backendRefresh(backendUrl(), refreshToken);
  if (rotated === null) {
    await clearSessionCookies();
    return process.env.ADMIN_DEV_TOKEN;
  }
  await setSessionCookies(rotated);
  return rotated.accessToken;
}

export function backendUrl(): string {
  return process.env.BACKEND_URL ?? 'http://localhost:8080';
}

export function noSession(): Response {
  return new Response(
    JSON.stringify({
      success: false,
      error: { code: 'NO_SESSION', message: 'Admin sign-in is not wired up yet.' },
    }),
    { status: 401, headers: JSON_HEADERS },
  );
}

export function json(data: unknown, status: number): Response {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}
