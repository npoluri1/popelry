'use client';

import { createContext, useContext } from 'react';

import type { ShortlistEntry } from '@/lib/shortlist';
import type { ShortlistState } from './use-shortlist';

/**
 * Shared shortlist state.
 *
 * The first version of this had each control call `useShortlist` for itself, and
 * that is wrong in a way that is easy to miss. Two components using the hook
 * separately get two independent copies of the list: the toggle's copy and the
 * count's copy, each reading `localStorage` once and each writing from its own
 * stale state. Tapping "add" on a card would leave the header count at zero,
 * and the compare page would open empty while the card showed a filled star.
 *
 * `localStorage` emits no change events to same-document listeners, so a hook
 * cannot observe another hook's write. One provider above the tree is the only
 * correct answer, and it also means a page with six cards does six state
 * updates when one of them is tapped, instead of six hooks each writing.
 *
 * The provider is deliberately not in `lib/`: it is React state, not product
 * logic, and keeping it apart is what lets `lib/shortlist.ts` stay pure and
 * testable.
 */
const ShortlistContext = createContext<ShortlistState | null>(null);

export const ShortlistProvider = ShortlistContext.Provider;

/**
 * Reads the shared shortlist.
 *
 * Throws outside a provider rather than quietly returning an empty list. A
 * silently-empty shortlist is a bug that reports itself as "the feature does not
 * work", which is much harder to trace than a stack trace at the component that
 * forgot its provider.
 */
export function useShortlistState(): ShortlistState {
  const state = useContext(ShortlistContext);
  if (state === null) {
    throw new Error('useShortlistState must be used inside <ShortlistProvider>');
  }
  return state;
}

/** Convenience for the two common actions, so call sites stay short. */
export function useShortlistActions(): Pick<ShortlistState, 'toggle' | 'remove' | 'clear'> {
  const { toggle, remove, clear } = useShortlistState();
  return { toggle, remove, clear };
}

export type { ShortlistEntry };
