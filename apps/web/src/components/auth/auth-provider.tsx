'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { fetchMe, logout as logoutCall, type AuthUser } from '@/lib/auth-client';

/**
 * Session state for the whole locale tree.
 *
 * One fetch on mount (`/api/auth/me`, which rotates an aged access token
 * itself), then nothing until something signs in or out. Deliberately no
 * interval polling: the refresh cookie is 30 days, the access cookie 15
 * minutes, and a page that outlives its access token gets rescued by the next
 * `me` call the client makes rather than by a timer guessing at expiry.
 */
interface AuthState {
  user: AuthUser | null;
  loading: boolean;
  signIn: (user: AuthUser | null) => void;
  signOut: () => Promise<void>;
  reload: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    try {
      setUser(await fetchMe());
    } catch {
      // A transient failure reads as "signed out" — the header shows the
      // sign-in control rather than an error nobody can act on.
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // The setState calls live in the promise callbacks rather than in the effect body, so a
    // resolved `me` response never re-renders the tree synchronously during mount. The
    // `cancelled` flag drops a response that arrives after unmount — without it a slow `/me`
    // sets state on a component that no longer exists.
    let cancelled = false;
    fetchMe().then(
      (user) => {
        if (cancelled) return;
        setUser(user);
        setLoading(false);
      },
      () => {
        if (cancelled) return;
        // A transient failure reads as "signed out" — the header shows the sign-in control
        // rather than an error nobody can act on.
        setUser(null);
        setLoading(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const signOut = useCallback(async () => {
    try {
      await logoutCall();
    } finally {
      setUser(null);
    }
  }, []);

  const value = useMemo<AuthState>(
    () => ({ user, loading, signIn: setUser, signOut, reload }),
    [user, loading, signOut, reload],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/** The session, or null outside the provider (server components never call this). */
export function useAuth(): AuthState {
  const state = useContext(AuthContext);
  if (state === null) {
    throw new Error('useAuth must be used inside <AuthProvider>');
  }
  return state;
}
