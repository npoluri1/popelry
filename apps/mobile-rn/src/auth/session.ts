/**
 * The signed-in session, as an external store — items S9 and S10.
 *
 * Same shape of store as `lib/shortlist-store.ts`: one module-level snapshot,
 * `subscribe`/`getSnapshot` for `useSyncExternalStore`, and a persistence seam
 * that is honest about where the data actually lives.
 *
 * ## Why a session survives an app restart
 *
 * The other RN stores are memory-only by design — a shortlist is a preference,
 * and losing it costs nothing. A session is different: a user who is signed out
 * every time the app restarts is a user who signs in again every time, and
 * `S9` asks for session persistence. So this store writes through to a storage
 * seam that resolves, in order:
 *
 *   1. an explicitly injected store (`setSessionStorage`) — tests, and the day
 *      `@react-native-async-storage/async-storage` lands, which is the seam the
 *      other RN stores already name;
 *   2. `globalThis.localStorage` — present on Expo web and absent on device;
 *   3. a module-level map, which lasts for the process and no longer.
 *
 * ## Why the access token is never read without checking its age
 *
 * An access token is short-lived (the backend's default is 15 minutes) and a
 * refresh token is a rotating credential: replaying a consumed one is the exact
 * trigger that makes the backend revoke the whole family. So refresh is
 * single-flight here — two callers racing across an expiry share one rotation
 * rather than issuing two — and the rotated token is persisted before it is
 * handed out, because a rotation the device does not store is a rotation that
 * signs the user out on the next restart.
 *
 * Nothing in this module logs a token, and no snapshot exposes one to a
 * component: `authHeaders()` is the only way to read the bearer value.
 */

import {
  fetchProfile,
  logout as logoutRequest,
  refreshSession,
  type AuthProfile,
  type AuthSession,
} from './api';

export type SessionStatus = 'unknown' | 'signed-out' | 'signed-in';

export type SessionSnapshot = {
  status: SessionStatus;
  session: AuthSession | null;
  profile: AuthProfile | null;
  /** True once storage has been read; false until `hydrate()` settles. */
  ready: boolean;
};

const EMPTY: SessionSnapshot = { status: 'unknown', session: null, profile: null, ready: false };

let snapshot: SessionSnapshot = EMPTY;
const listeners = new Set<() => void>();

function emit(next: SessionSnapshot): void {
  snapshot = next;
  for (const listener of listeners) listener();
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getSnapshot(): SessionSnapshot {
  return snapshot;
}

// ------------------------------------------------------------------ storage

export interface SessionStorage {
  getItem(key: string): string | null | Promise<string | null>;
  setItem(key: string, value: string): void | Promise<void>;
  removeItem(key: string): void | Promise<void>;
}

export const SESSION_STORAGE_KEY = 'popelry.session.v1';

/** Process-lifetime fallback: honest about not surviving a restart. */
function memoryStorage(): SessionStorage {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
    },
  };
}

function resolveDefaultStorage(): SessionStorage {
  const candidate = (globalThis as { localStorage?: SessionStorage }).localStorage;
  return candidate != null &&
    typeof candidate.getItem === 'function' &&
    typeof candidate.setItem === 'function'
    ? candidate
    : memoryStorage();
}

let storage: SessionStorage = resolveDefaultStorage();

/** Replaces the storage seam. Tests inject a fake; a device build injects AsyncStorage. */
export function setSessionStorage(next: SessionStorage): void {
  storage = next;
}

/** What `persist`/`hydrate` actually read and write — exported for the tests. */
interface StoredSession {
  session: AuthSession;
  /** `Date.now()` at issue, so `expiresIn` becomes a wall-clock expiry. */
  obtainedAt: number;
}

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

function deserialise(raw: string): StoredSession | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const row = asRecord(parsed);
  const session = row['session'];
  const obtainedAt = row['obtainedAt'];
  if (typeof session !== 'object' || session === null) return null;
  const accessToken = asRecord(session)['accessToken'];
  if (typeof accessToken !== 'string' || accessToken.length === 0) return null;
  return {
    session: session as AuthSession,
    obtainedAt: typeof obtainedAt === 'number' ? obtainedAt : 0,
  };
}

function serialise(stored: StoredSession): string {
  return JSON.stringify(stored);
}

async function persist(stored: StoredSession): Promise<void> {
  try {
    await storage.setItem(SESSION_STORAGE_KEY, serialise(stored));
  } catch {
    // A write that fails (private mode, full disk) leaves the user signed in for
    // this run. That is a degraded session, not a broken one.
  }
}

async function clearStored(): Promise<void> {
  try {
    await storage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Same reasoning as `persist`: the in-memory state is already signed out.
  }
}

// ------------------------------------------------------------------ expiry

/** Skew so a token that expires mid-request is refreshed before it is used. */
const EXPIRY_SKEW_MS = 30_000;

let obtainedAt = 0;

function expiryAt(): number {
  if (snapshot.session === null) return 0;
  return obtainedAt + snapshot.session.expiresIn * 1000;
}

function expired(): boolean {
  if (snapshot.session === null) return true;
  return expiryAt() - EXPIRY_SKEW_MS <= Date.now();
}

// Single-flight: one rotation in progress, shared by every caller racing an expiry.
let refreshing: Promise<string | null> | null = null;

async function rotate(): Promise<string | null> {
  const current = snapshot.session;
  if (current === null) return null;
  if (current.refreshToken == null) {
    // Nothing to rotate with: an access-token-only session simply ends.
    await signOut({ revoke: false });
    return null;
  }
  try {
    const next = await refreshSession(current.refreshToken);
    obtainedAt = Date.now();
    emit({ ...snapshot, status: 'signed-in', session: next, ready: true });
    await persist({ session: next, obtainedAt });
    return next.accessToken;
  } catch {
    // A refused rotation means the family was revoked or reused. The only
    // correct response is to stop being signed in, not to retry.
    await signOut({ revoke: false });
    return null;
  }
}

/**
 * A valid access token, refreshing once if the current one has aged out.
 * Null when there is no session (or the refresh was refused).
 */
export async function getAccessToken(): Promise<string | null> {
  if (snapshot.status !== 'signed-in' || snapshot.session === null) return null;
  if (!expired()) return snapshot.session.accessToken;
  if (refreshing === null) {
    refreshing = rotate().finally(() => {
      refreshing = null;
    });
  }
  return refreshing;
}

/** The Authorization headers for an authenticated call, or `{}` when signed out. */
export async function authHeaders(): Promise<Record<string, string>> {
  const token = await getAccessToken();
  return token == null || token.length === 0 ? {} : { Authorization: `Bearer ${token}` };
}

// ------------------------------------------------------------------ actions

let hydrating: Promise<void> | null = null;

/**
 * Reads storage once and adopts what it finds. Idempotent: concurrent callers
 * share one read. A stored session whose refresh is refused ends up
 * `signed-out`, which is the truth rather than a failure.
 */
export function hydrate(): Promise<void> {
  if (hydrating !== null) return hydrating;
  hydrating = (async () => {
    let raw: string | null = null;
    try {
      raw = await storage.getItem(SESSION_STORAGE_KEY);
    } catch {
      raw = null;
    }
    const stored = raw == null ? null : deserialise(raw);
    if (stored === null) {
      emit({ status: 'signed-out', session: null, profile: null, ready: true });
      return;
    }
    obtainedAt = stored.obtainedAt;
    emit({ status: 'signed-in', session: stored.session, profile: null, ready: true });
    if (expired()) {
      // Refresh here rather than on first use: a hydrate that leaves an expired
      // token in the snapshot is a snapshot that lies about being signed in.
      await getAccessToken();
    }
  })();
  return hydrating;
}

/** Adopts a session issued by sign-in, sign-up, OTP or an MFA step-up. */
export function signIn(session: AuthSession): void {
  obtainedAt = Date.now();
  emit({ status: 'signed-in', session, profile: null, ready: true });
  void persist({ session, obtainedAt });
}

/** Stores the profile fetched from `/v1/profile` alongside the session. */
export function setProfile(profile: AuthProfile | null): void {
  emit({ ...snapshot, profile });
}

/** Loads `/v1/profile` with the current token. Null when signed out. */
export async function loadProfile(): Promise<AuthProfile | null> {
  const token = await getAccessToken();
  if (token == null) return null;
  const profile = await fetchProfile(token);
  setProfile(profile);
  return profile;
}

/**
 * Signs out of this device, and of the backend when there is a token to revoke.
 * The local state is cleared first: revocation is best effort and must never be
 * what decides whether this device stops showing a signed-in account.
 */
export async function signOut(options: { revoke?: boolean } = {}): Promise<void> {
  const previous = snapshot.session;
  emit({ status: 'signed-out', session: null, profile: null, ready: true });
  obtainedAt = 0;
  await clearStored();
  if (options.revoke !== false && previous != null) {
    await logoutRequest(previous.accessToken);
  }
}

/** Test seam: forget in-memory state between cases without touching storage. */
export function resetSessionForTests(): void {
  snapshot = EMPTY;
  obtainedAt = 0;
  hydrating = null;
  refreshing = null;
  listeners.clear();
}
