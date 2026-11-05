import { meResponse } from '@/lib/auth-routes';

export const dynamic = 'force-dynamic';

/** GET /api/auth/me — the signed-in profile, refreshing once when the access token aged out. */
export async function GET() {
  return meResponse();
}
