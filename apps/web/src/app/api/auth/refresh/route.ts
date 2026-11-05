import { refreshResponse } from '@/lib/auth-routes';

export const dynamic = 'force-dynamic';

/** POST /api/auth/refresh — rotate the refresh token and persist the new pair. */
export async function POST() {
  return refreshResponse();
}
