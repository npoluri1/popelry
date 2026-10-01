import { proxyOverview } from '@/lib/analytics';

/**
 * Operator-facing analytics proxy.
 *
 * The credential lives here, on the server, never in a browser bundle. Three
 * sources, in order:
 *
 *  1. The `popelry_admin_session` httpOnly cookie, set by the OIDC callback
 *     when sign-in is wired (placeholder today).
 *  2. `ADMIN_DEV_TOKEN`, an environment variable a developer sets to preview
 *     the console with a locally minted dev token. Not committed, not bundled,
 *     and any value is overridden by a real session cookie.
 *
 * Everything is streamed back with `no-store`: the same posture as the rest of
 * the console, and doubly important here because this payload is what makes a
 * map of "how busy is the market right now" readable.
 */

export const runtime = 'nodejs';

const JSON_HEADERS = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store, private',
};

export async function GET() {
  const { cookies } = await import('next/headers');
  const token =
    (await cookies()).get('popelry_admin_session')?.value ?? process.env.ADMIN_DEV_TOKEN;

  if (!token) {
    return new Response(
      JSON.stringify({
        success: false,
        error: {
          code: 'NO_SESSION',
          message: 'Admin sign-in is not wired up yet.',
        },
      }),
      { status: 401, headers: JSON_HEADERS },
    );
  }

  const backendUrl = process.env.BACKEND_URL ?? 'http://localhost:8080';
  const { status, data } = await proxyOverview(token, backendUrl);
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}