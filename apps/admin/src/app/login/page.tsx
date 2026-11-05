'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { COUNTRY_CODES } from '@/lib/admin-auth';
import { fetchSession, postLogin, postMfa } from '@/lib/admin-client';

/**
 * Operations console sign-in — item S11.
 *
 * Two steps over one form. The password step may come back with `mfaRequired`,
 * in which case the same card swaps to a six-digit code field: the challenge is
 * already parked in an httpOnly cookie by the route handler, so this page only
 * ever holds the code. Submitting with no password field visible posts the code;
 * the mode is the form's, not something the visitor picks.
 *
 * The country select is not decoration. The backend keys an account by
 * `(identifier, country_code)` — the same email signed in under the other
 * market is a different account — so leaving it out would make sign-in fail in
 * a way that reads as "wrong password".
 */
export default function LoginPage() {
  const router = useRouter();
  const [countryCode, setCountryCode] = useState<string>('IN');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [mfaRequired, setMfaRequired] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetchSession().then((session) => {
      // Already signed in: the console is where this page's visitor wants to
      // be, so do not make them submit a form to be told so.
      if (!cancelled && session.authenticated) router.replace('/');
    });
    return () => {
      cancelled = true;
    };
  }, [router]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setMessage(null);

    const outcome = mfaRequired
      ? await postMfa(code.trim())
      : await postLogin({ countryCode, identifier: identifier.trim(), password });

    if (outcome.ok) {
      router.replace('/');
      router.refresh();
      return;
    }

    if (outcome.mfaRequired === true) {
      setMfaRequired(true);
      setCode('');
      setMessage('Enter the 6-digit code from your authenticator app.');
      setBusy(false);
      return;
    }

    setMessage(outcome.message ?? 'Sign-in failed. Try again.');
    setBusy(false);
  };

  return (
    <main className="signin">
      <form className="panel signin__card" onSubmit={(event) => void submit(event)}>
        <header className="panel__header">
          <div>
            <h1>Operations sign-in</h1>
            <p className="panel__meta">
              {mfaRequired
                ? 'Your password was accepted. A second factor is required for this account.'
                : 'Operator accounts only. The same credentials as the rest of the platform — an operations role is what opens this door.'}
            </p>
          </div>
        </header>

        {!mfaRequired ? (
          <>
            <p className="field">
              <label htmlFor="country">Country</label>
              <select
                id="country"
                value={countryCode}
                onChange={(event) => setCountryCode(event.target.value)}
              >
                {COUNTRY_CODES.map((entry) => (
                  <option key={entry} value={entry}>
                    {entry}
                  </option>
                ))}
              </select>
            </p>
            <p className="field">
              <label htmlFor="identifier">Email or phone</label>
              <input
                id="identifier"
                name="username"
                autoComplete="username"
                value={identifier}
                onChange={(event) => setIdentifier(event.target.value)}
                required
              />
            </p>
            <p className="field">
              <label htmlFor="password">Password</label>
              <input
                id="password"
                type="password"
                name="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </p>
          </>
        ) : (
          <p className="field">
            <label htmlFor="code">Authenticator code</label>
            <input
              id="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/[^0-9]/g, ''))}
              required
            />
          </p>
        )}

        {message !== null ? (
          <p className="form-error" role="alert">
            {message}
          </p>
        ) : null}

        <button className="btn" type="submit" disabled={busy}>
          {busy ? 'Signing in…' : mfaRequired ? 'Verify' : 'Sign in'}
        </button>

        {mfaRequired ? (
          <button
            className="btn btn--ghost"
            type="button"
            disabled={busy}
            onClick={() => {
              setMfaRequired(false);
              setCode('');
              setMessage(null);
            }}
          >
            Use a different account
          </button>
        ) : null}
      </form>
    </main>
  );
}
