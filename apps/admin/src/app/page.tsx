import { OverviewDashboard } from '@/components/overview-dashboard';
import { Providers } from '@/app/providers';

/**
 * Admin console.
 *
 * The sign-in story is unchanged: authentication must go through the backend
 * OIDC flow, and until a session cookie exists the dashboard surfaces that in
 * the browser instead of minting, storing or accepting a client-side token.
 *
 * What changed is that the surface itself is now built. The dashboard reads
 * `GET /v1/admin/analytics/overview` through `/api/analytics/overview`, which
 * is the same-origin proxy that owns the credential, so the browser never
 * touches an admin token.
 */
export default function AdminPage() {
  return (
    <Providers>
      <OverviewDashboard />
    </Providers>
  );
}