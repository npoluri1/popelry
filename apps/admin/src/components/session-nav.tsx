'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { fetchSession, postLogout } from '@/lib/admin-client';

/**
 * The console's session control — item S11.
 *
 * Sign-in and sign-out are the two states this nav has to distinguish, and it
 * asks the server rather than reading a token, because the token is in an
 * httpOnly cookie this component cannot see. The roles it shows come back from
 * `/api/auth/session`, which reads them from the readable roles cookie — the
 * one cookie that exists for exactly this purpose.
 *
 * While the first answer is in flight nothing is shown: a nav that flashes
 * "Sign in" to an operator who is already signed in is a nav that lies for a
 * moment on every page load.
 */
export function SessionNav() {
  const router = useRouter();
  const [state, setState] = useState<{ authenticated: boolean; roles: string[] } | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void fetchSession().then((session) => {
      if (!cancelled) setState({ authenticated: session.authenticated, roles: session.roles });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (state === null) return null;

  if (!state.authenticated) {
    return <Link href="/login">Sign in</Link>;
  }

  return (
    <span className="nav__session">
      <span className="nav__roles">{state.roles.join(', ') || 'signed in'}</span>
      <button
        type="button"
        className="nav__signout"
        disabled={signingOut}
        onClick={() => {
          setSigningOut(true);
          // Cookies are already gone by the time this resolves, so the
          // redirect lands on a gate that will bounce it again anyway — the
          // router is what keeps the transition inside Next's navigation.
          void postLogout().finally(() => {
            router.replace('/login');
            router.refresh();
          });
        }}
      >
        {signingOut ? 'Signing out…' : 'Sign out'}
      </button>
    </span>
  );
}
