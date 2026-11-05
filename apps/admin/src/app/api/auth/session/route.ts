import { hasAdminRole } from '@/lib/admin-auth';
import { readSession, ROLES_COOKIE } from '@/lib/admin-cookies';
import { json } from '@/lib/admin-proxy';

/**
 * `GET /api/auth/session` — what the sign-in page needs to render itself.
 *
 * It reports the cookies this origin already holds and nothing else: no
 * backend round trip, no claim decoding, no token echo. The nav reads the roles
 * cookie directly; this route exists so the login screen can tell "already
 * signed in, go to the console" from "sign in again" without guessing.
 */
export const runtime = 'nodejs';

export async function GET() {
  const stored = await readSession();
  if (stored === null) return json({ authenticated: false, roles: [] }, 200);

  const { cookies } = await import('next/headers');
  const rawRoles = (await cookies()).get(ROLES_COOKIE)?.value ?? '[]';
  let roles: string[] = [];
  try {
    const parsed: unknown = JSON.parse(rawRoles);
    if (Array.isArray(parsed)) roles = parsed.filter((entry): entry is string => typeof entry === 'string');
  } catch {
    roles = [];
  }

  return json({ authenticated: true, roles, operator: hasAdminRole(roles) }, 200);
}
