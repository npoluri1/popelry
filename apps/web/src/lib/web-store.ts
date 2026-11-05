'use client';

/**
 * Browser storage, the boring way.
 *
 * Four of the new features persist something the server does not own: the
 * shortlist, the demand captures, the case threads and the report history. All three are session
 * artifacts on one device, so `localStorage` is the right tool — but it is a
 * hostile place to read from, and the rules below are all learned the hard way.
 *
 * The rules:
 *
 *   1. **Never at module scope.** Reading `localStorage` while a module is being
 *      evaluated throws during server rendering, because there is no
 *      `localStorage` on the server at all. Every read here happens inside a
 *      function that only a client component calls from an effect or a handler.
 *
 *   2. **Never throw.** Storage throws for reasons that have nothing to do with
 *      the caller: Safari's private mode, a full quota, a disabled-cookies
 *      setting, and the `SecurityError` a sandboxed iframe gets on access. A
 *      shortlist that takes the expert directory down because storage is
 *      unavailable is an outage caused by a feature nobody was using.
 *
 *   3. **Private browsing is a degraded mode, not a broken one.** A write that
 *      fails is dropped and the in-memory state the caller already holds carries
 *      on, so the shortlist works for the session and simply does not survive a
 *      reload. The UI says "saved on this device"; on a device that cannot
 *      remember, that sentence is still true until the tab closes.
 *
 * The names are namespaced and versioned. `popelry.v1.shortlist` rather than
 * `shortlist`, so nothing here collides with another app on the same origin, and
 * so the shape can change in Stage 15 when the shortlist becomes a server table
 * without leaving a stale key behind for the new code to misread.
 */

const NAMESPACE = 'popelry.v1';

/** A short key that cannot be a prototype property. */
export type StoreKey = 'shortlist' | 'demand' | 'threads' | 'reports';

function fullKey(key: StoreKey): string {
  return `${NAMESPACE}.${key}`;
}

function storage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    // Access itself can throw under a strict privacy setting, not just the
    // read. Both are handled the same way: no storage, carry on in memory.
    return null;
  }
}

export function readStored(key: StoreKey): string | null {
  const store = storage();
  if (store === null) return null;
  try {
    return store.getItem(fullKey(key));
  } catch {
    return null;
  }
}

export function writeStored(key: StoreKey, value: string): boolean {
  const store = storage();
  if (store === null) return false;
  try {
    store.setItem(fullKey(key), value);
    return true;
  } catch {
    // Quota exceeded, or a store that is read-only. The caller keeps the value in
    // memory either way, so this is a downgrade and not a failure.
    return false;
  }
}

export function clearStored(key: StoreKey): void {
  const store = storage();
  if (store === null) return;
  try {
    store.removeItem(fullKey(key));
  } catch {
    // Nothing to do. The value is already unreachable for this session.
  }
}
