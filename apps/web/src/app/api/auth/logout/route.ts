import { logoutResponse } from '@/lib/auth-routes';

export const dynamic = 'force-dynamic';

/** POST /api/auth/logout — revoke at the backend and clear the cookies, always both. */
export async function POST() {
  return logoutResponse();
}
