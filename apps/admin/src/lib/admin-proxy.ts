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

export async function adminToken(): Promise<string | undefined> {
  const { cookies } = await import('next/headers');
  return (await cookies()).get('popelry_admin_session')?.value ?? process.env.ADMIN_DEV_TOKEN;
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
