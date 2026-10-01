'use client';

import { useMemo, type ReactNode } from 'react';

import { ShortlistProvider } from './shortlist-context';
import { useShortlist } from './use-shortlist';

/**
 * The one place shortlist state is created.
 *
 * `useShortlist` is a hook, and `ShortlistProvider` is a context provider rather
 * than a component, so the state needs an owner. This is the owner: a client
 * component mounted once, high in the tree, whose only job is to hold the list
 * and hand it down.
 *
 * It is deliberately not the same module as the provider. A provider that also
 * *creates* the state cannot be consumed by the components that read the state
 * without importing the creator, and the first version of this had exactly that
 * cycle — `shortlist-toggle` needed the hook, the hook needed the provider, and
 * the provider needed nothing, which only works by accident of import order.
 */
export function ShortlistShell({ children }: { children: ReactNode }) {
  const state = useShortlist();

  // `useMemo` is not a micro-optimisation here. Without it a new context value
  // is created on every render of this component, and every consumer in the tree
  // re-renders when the parent re-renders for an unrelated reason — the header's
  // language switch would re-render every expert card on the page.
  const value = useMemo(() => state, [state]);

  return <ShortlistProvider value={value}>{children}</ShortlistProvider>;
}
