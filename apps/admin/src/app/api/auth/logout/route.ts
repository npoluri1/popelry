import { backendLogout } from '@/lib/admin-backend';
import { clearSessionCookies, readSession } from '@/lib/admin-cookies';
import { backendUrl, json } from '@/lib/admin-proxy';

/**
 * `POST /api/auth/logout` — item S11.
 *
 * Local first, revocation second. The cookies are dropped before the backend is
 * asked to revoke the session family, because the thing that must never depend
 * on the network is this browser ceasing to be signed in: a revoked-but-still-
 * cookied console is a confusing state, while a cleared-but-still-valid token
 * expires on its own and cannot be reached from this page.
 */
export const runtime = 'nodejs';

export async function POST() {
  const stored = await readSession();
  await clearSessionCookies();

  if (stored !== null) {
    await backendLogout(backendUrl(), stored.accessToken);
  }

  return json({ ok: true }, 200);
}
