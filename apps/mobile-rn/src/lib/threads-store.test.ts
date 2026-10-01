import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  __resetThreadsStore,
  findThread,
  getServerSnapshot,
  getSnapshot,
  selectLatestExperts,
  storeAppend,
  storeClear,
  storeClearOne,
  storeResumeText,
  storeStart,
  subscribe,
} from './threads-store';

/**
 * The RN threads store mirrors the web store's mutator names so the component
 * flow ports verbatim; the platform difference (no persistence to hydrate) leaves
 * the mutation semantics the interesting surface to pin.
 */

const AT = '2026-01-01T10:00:00.000Z';
const LATER = '2026-01-02T10:00:00.000Z';
const ask = 'My air conditioner is not cooling and the compressor clicks';

describe('threads store (RN)', () => {
  beforeEach(() => {
    __resetThreadsStore();
  });

  afterEach(() => {
    __resetThreadsStore();
  });

  it('starts empty and ready, because memory needs no hydration', () => {
    expect(getServerSnapshot()).toEqual({ threads: [], ready: true, persisted: null });
    expect(getSnapshot()).toEqual(getServerSnapshot());
  });

  it('files the opening request and notifies subscribers', () => {
    const seen: number[] = [];
    const unsubscribe = subscribe(() => seen.push(getSnapshot().threads.length));
    const thread = storeStart({ text: ask, at: AT, categoryKey: 'HOME_SERVICES' });
    expect(thread?.originalText).toBe(ask);
    expect(thread?.categoryKey).toBe('HOME_SERVICES');
    expect(seen.at(-1)).toBe(1);
    unsubscribe();
  });

  it('refuses a blank opening rather than opening an empty case', () => {
    subscribe(() => undefined);
    expect(storeStart({ text: '   ', at: AT })).toBeNull();
    expect(getSnapshot().threads).toEqual([]);
  });

  it('returns the existing thread when the same request is filed again', () => {
    subscribe(() => undefined);
    const first = storeStart({ text: ask, at: AT });
    const second = storeStart({ text: ask, at: LATER });
    expect(second?.id).toBe(first?.id);
    expect(getSnapshot().threads).toHaveLength(1);
  });

  it('appends a turn to an existing thread and marks a match', () => {
    subscribe(() => undefined);
    const thread = storeStart({ text: ask, at: AT });
    const matched = storeAppend({
      id: thread!.id,
      originalText: ask,
      turn: { kind: 'match', text: 'Matched 3 experts', expertIds: ['a', 'b'], at: LATER },
    });
    expect(matched?.status).toBe('matched');
    expect(findThread(thread!.id)?.status).toBe('matched');
    expect(storeResumeText(thread!.id)).toContain(ask);
  });

  it('creates the thread it is appending to when none exists yet', () => {
    subscribe(() => undefined);
    const thread = storeAppend({
      id: null,
      originalText: ask,
      turn: { kind: 'ask', text: 'The filter was just replaced', at: LATER },
    });
    expect(thread?.turns).toHaveLength(2);
    expect(getSnapshot().threads).toHaveLength(1);
  });

  it('refuses to anchor on blank text', () => {
    subscribe(() => undefined);
    expect(
      storeAppend({
        id: null,
        originalText: '   ',
        turn: { kind: 'ask', text: 'x', at: LATER },
      }),
    ).toBeNull();
  });

  it('resolves a resume payload for a known thread and nothing for an unknown one', () => {
    const thread = storeStart({ text: ask, at: AT });
    expect(storeResumeText(thread!.id)).toBe(ask);
    expect(storeResumeText('th_missing')).toBeNull();
  });

  it('sorts by most recent activity, so the freshest case is first', () => {
    subscribe(() => undefined);
    storeStart({ text: 'Older problem', at: AT });
    storeStart({ text: 'Newer problem', at: LATER });
    expect(getSnapshot().threads[0]?.title).toBe('Newer problem');
  });

  it('removes one case by id', () => {
    subscribe(() => undefined);
    const thread = storeStart({ text: ask, at: AT });
    storeClearOne(thread!.id);
    expect(getSnapshot().threads).toEqual([]);
  });

  it('clears every case', () => {
    subscribe(() => undefined);
    storeStart({ text: 'One', at: AT });
    storeStart({ text: 'Two', at: AT });
    storeClear();
    expect(getSnapshot().threads).toEqual([]);
  });

  it('reports the latest matched experts for a thread', () => {
    const thread = storeAppend({
      id: storeStart({ text: ask, at: AT })!.id,
      originalText: ask,
      turn: { kind: 'match', text: 'Matched', expertIds: ['a', 'b'], at: LATER },
    });
    expect(selectLatestExperts(thread!)).toEqual(['a', 'b']);
  });
});