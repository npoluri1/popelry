import { Providers } from '@/app/providers';
import { SupportConsole } from '@/components/support-console';

/**
 * Support console.
 *
 * Same sign-in posture as the overview: authentication must come from the
 * backend OIDC flow (or `ADMIN_DEV_TOKEN` for a local preview), so the browser
 * never handles an admin token. Each queue is read through a same-origin proxy
 * route that owns the credential.
 */
export default function SupportPage() {
  return (
    <Providers>
      <SupportConsole />
    </Providers>
  );
}
