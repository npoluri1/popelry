import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AuthProfile, AuthSession } from './api';
import type { SessionStorage } from './session';

vi.mock('./api', () => ({
  fetchProfile: vi.fn(),
  logout: vi.fn(async () => undefined),
  refreshSession: vi.fn(),
}));

import { fetchProfile, logout, refreshSession } from './api';
import {
  SESSION_STORAGE_KEY,
  authHeaders,
  getAccessToken,
  getSnapshot,
  hydrate,
  loadProfile,
  resetSessionForTests,
  setSessionStorage,
  signIn,
  signOut,
  subscribe,
} from './session';

/**
 * The session's own contract: what survives a restart, what happens at expiry,
 * and what a signer-out leaves behind. Every case runs against an injected
 * storage seam, so nothing here depends on a browser, a device or a backend.
 */

function fakeStorage(initial: Record<string, string> = {}): SessionStorage & {
  data: Map<string, string>;
} {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

function session(overrides: Partial<AuthSession> = {}): AuthSession {
  return {
    userId: 'u-1',
    accessToken: 'at-1',
    tokenType: 'Bearer',
    expiresIn: 900,
    refreshToken: 'rt-1',
    sessionId: 's-1',
    roles: ['CUSTOMER'],
    mfaEnrollmentRequired: false,
    ...overrides,
  };
}

const profile: AuthProfile = {
  userId: 'u-1',
  email: 'asha@example.com',
  phone: null,
  displayName: 'Asha',
  status: 'ACTIVE',
  roles: ['CUSTOMER'],
  countryCode: 'IN',
  preferredLanguage: 'en',
  mfaEnabled: false,
};

let storage: SessionStorage & { data: Map<string, string> };

beforeEach(() => {
  vi.clearAllMocks();
  storage = fakeStorage();
  setSessionStorage(storage);
  resetSessionForTests();
});

afterEach(() => {
  vi.useRealTimers();
  resetSessionForTests();
  setSessionStorage(fakeStorage());
});

describe('hydrate', () => {
  it('starts signed out when storage holds nothing', async () => {
    await hydrate();
    expect(getSnapshot()).toMatchObject({ status: 'signed-out', ready: true, session: null });
  });

  it('restores a session written by a previous run', async () => {
    signIn(session());
    // A new process reads the same storage: reset the memory, keep the disk.
    resetSessionForTests();
    await hydrate();
    expect(getSnapshot().status).toBe('signed-in');
    expect(getSnapshot().session?.accessToken).toBe('at-1');
    expect(getSnapshot().ready).toBe(true);
  });

  it('ignores corrupt storage instead of crashing on launch', async () => {
    storage.data.set(SESSION_STORAGE_KEY, 'not json');
    await hydrate();
    expect(getSnapshot().status).toBe('signed-out');
  });

  it('refreshes an aged-out session during hydrate, not on first use', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    signIn(session());
    vi.setSystemTime(new Date('2026-01-01T00:20:00Z'));
    resetSessionForTests();

    vi.mocked(refreshSession).mockResolvedValue(session({ accessToken: 'at-2', refreshToken: 'rt-2' }));
    await hydrate();

    expect(refreshSession).toHaveBeenCalledWith('rt-1');
    expect(getSnapshot().session?.accessToken).toBe('at-2');
    // The rotation is persisted before it is handed out.
    expect(storage.data.get(SESSION_STORAGE_KEY)).toContain('at-2');
  });

  it('ends signed out when the stored refresh token is refused', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    signIn(session());
    vi.setSystemTime(new Date('2026-01-01T00:20:00Z'));
    resetSessionForTests();

    vi.mocked(refreshSession).mockRejectedValue(new Error('revoked'));
    await hydrate();

    expect(getSnapshot().status).toBe('signed-out');
    expect(storage.data.has(SESSION_STORAGE_KEY)).toBe(false);
  });

  it('shares one read between concurrent callers', async () => {
    await Promise.all([hydrate(), hydrate(), hydrate()]);
    expect(getSnapshot().ready).toBe(true);
  });
});

describe('getAccessToken', () => {
  it('returns null when signed out', async () => {
    await hydrate();
    await expect(getAccessToken()).resolves.toBeNull();
    await expect(authHeaders()).resolves.toEqual({});
  });

  it('returns the current token while it is fresh', async () => {
    signIn(session());
    await expect(getAccessToken()).resolves.toBe('at-1');
    await expect(authHeaders()).resolves.toEqual({ Authorization: 'Bearer at-1' });
  });

  it('rotates once when the access token has aged out', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    signIn(session());
    vi.setSystemTime(new Date('2026-01-01T00:20:00Z'));

    vi.mocked(refreshSession).mockResolvedValue(session({ accessToken: 'at-2', refreshToken: 'rt-2' }));
    await expect(getAccessToken()).resolves.toBe('at-2');
    expect(refreshSession).toHaveBeenCalledTimes(1);
  });

  it('shares one rotation across callers racing the same expiry', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    signIn(session());
    vi.setSystemTime(new Date('2026-01-01T00:20:00Z'));

    vi.mocked(refreshSession).mockResolvedValue(session({ accessToken: 'at-2' }));
    const tokens = await Promise.all([getAccessToken(), getAccessToken(), getAccessToken()]);

    // Two rotations of the same refresh token would trip reuse detection and
    // revoke the family: the whole point of single-flight is this assertion.
    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(tokens).toEqual(['at-2', 'at-2', 'at-2']);
  });

  it('signs the device out when the rotation is refused', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    signIn(session());
    vi.setSystemTime(new Date('2026-01-01T00:20:00Z'));

    vi.mocked(refreshSession).mockRejectedValue(new Error('revoked'));
    await expect(getAccessToken()).resolves.toBeNull();
    expect(getSnapshot().status).toBe('signed-out');
    expect(storage.data.has(SESSION_STORAGE_KEY)).toBe(false);
  });
});

describe('signOut', () => {
  it('clears the device first and revokes second', async () => {
    signIn(session());
    await signOut();

    expect(getSnapshot().status).toBe('signed-out');
    expect(storage.data.has(SESSION_STORAGE_KEY)).toBe(false);
    expect(logout).toHaveBeenCalledWith('at-1');
  });

  it('can skip the revoke for a rotation that was already refused', async () => {
    signIn(session());
    await signOut({ revoke: false });
    expect(logout).not.toHaveBeenCalled();
    expect(getSnapshot().status).toBe('signed-out');
  });
});

describe('loadProfile', () => {
  it('fetches with the session token and stores the result', async () => {
    signIn(session());
    vi.mocked(fetchProfile).mockResolvedValue(profile);

    const loaded = await loadProfile();

    expect(fetchProfile).toHaveBeenCalledWith('at-1');
    expect(loaded).toEqual(profile);
    expect(getSnapshot().profile).toEqual(profile);
  });

  it('does nothing when there is no session', async () => {
    await hydrate();
    await expect(loadProfile()).resolves.toBeNull();
    expect(fetchProfile).not.toHaveBeenCalled();
  });
});

describe('subscribe', () => {
  it('notifies on every state change and stops when unsubscribed', () => {
    const seen = vi.fn();
    const unsubscribe = subscribe(seen);

    signIn(session());
    expect(seen).toHaveBeenCalledTimes(1);

    unsubscribe();
    void signOut({ revoke: false });
    expect(seen).toHaveBeenCalledTimes(1);
  });
});
