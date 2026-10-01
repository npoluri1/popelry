import { describe, expect, it } from 'vitest';

import {
  SHORTLIST_LIMIT,
  addToShortlist,
  compareRows,
  isShortlistFull,
  isShortlisted,
  readShortlist,
  removeFromShortlist,
  serialiseShortlist,
  toggleShortlist,
  type ShortlistEntry,
} from './shortlist';

const entry = (id: string): ShortlistEntry => ({
  id,
  name: `Expert ${id}`,
  headline: 'Headline',
  rating: 4.8,
  pricePerMinuteMinor: 1400,
  currency: 'INR',
  availableNow: true,
  rank: 1,
  reasons: ['covers the skill you need'],
});

/**
 * The cap is the product decision in this file, so it is the thing tested first.
 * A compare table of ten rows does not help anyone choose, and the limit is
 * enforced in one function so the three call sites cannot disagree about it.
 * Ported from the web client's `shortlist.test.ts`; the logic is shared.
 */
describe('the cap', () => {
  it('holds at three', () => {
    expect(SHORTLIST_LIMIT).toBe(3);
  });

  it('refuses a fourth expert and says so, rather than dropping one silently', () => {
    let list: ShortlistEntry[] = [];
    list = addToShortlist(list, entry('a'));
    list = addToShortlist(list, entry('b'));
    list = addToShortlist(list, entry('c'));

    const outcome = toggleShortlist(list, entry('d'));
    expect(outcome.added).toBe(false);
    // Reported, not hidden: the UI has to be able to tell the customer why their
    // pick did not appear.
    expect(outcome.rejected).toBe(true);
    expect(outcome.list).toHaveLength(SHORTLIST_LIMIT);
  });

  it('makes room again once something is removed', () => {
    let list: ShortlistEntry[] = [entry('a'), entry('b'), entry('c')];
    list = removeFromShortlist(list, 'b');
    expect(isShortlistFull(list)).toBe(false);
    expect(toggleShortlist(list, entry('d')).added).toBe(true);
  });
});

describe('toggleShortlist', () => {
  it('adds then removes the same expert', () => {
    const added = toggleShortlist([], entry('a'));
    expect(added.added).toBe(true);
    expect(isShortlisted(added.list, 'a')).toBe(true);

    const removed = toggleShortlist(added.list, entry('a'));
    expect(removed.list).toEqual([]);
  });

  it('is idempotent on id, so a double tap cannot produce a duplicate row', () => {
    // A duplicate in this list becomes a duplicate booking later.
    const first = addToShortlist([], entry('a'));
    const second = addToShortlist(first, entry('a'));
    expect(second).toHaveLength(1);
  });

  it('never mutates the list it was handed', () => {
    const original: ShortlistEntry[] = [entry('a')];
    toggleShortlist(original, entry('b'));
    expect(original).toHaveLength(1);
  });

  it('removing something that is not there is a no-op', () => {
    const list = [entry('a')];
    expect(removeFromShortlist(list, 'z')).toEqual(list);
  });
});

describe('readShortlist', () => {
  it('round-trips a list', () => {
    const list = [entry('a'), entry('b')];
    expect(readShortlist(serialiseShortlist(list))).toEqual(list);
  });

  it('returns an empty list rather than throwing on a corrupt value', () => {
    // This is a store key a user can edit, and a shortlist that throws takes the
    // expert directory down with it.
    expect(readShortlist('{not json')).toEqual([]);
    expect(readShortlist('null')).toEqual([]);
    expect(readShortlist('{"a":1}')).toEqual([]);
    expect(readShortlist('')).toEqual([]);
    expect(readShortlist(null)).toEqual([]);
    expect(readShortlist(undefined)).toEqual([]);
  });

  it('drops an entry with no id, which could never be removed or booked', () => {
    const raw = JSON.stringify([{ name: 'Nameless' }, entry('a')]);
    expect(readShortlist(raw)).toHaveLength(1);
  });

  it('de-duplicates and caps, so a hand-edited key cannot exceed the UI limit', () => {
    const raw = JSON.stringify([entry('a'), entry('a'), entry('b'), entry('c'), entry('d')]);
    const list = readShortlist(raw);
    expect(list).toHaveLength(SHORTLIST_LIMIT);
    expect(new Set(list.map((row) => row.id)).size).toBe(SHORTLIST_LIMIT);
  });

  it('refuses an unbounded payload', () => {
    expect(readShortlist('x'.repeat(40_000))).toEqual([]);
  });

  it('degrades missing optional fields instead of losing the row', () => {
    const list = readShortlist(JSON.stringify([{ id: 'a' }]));
    expect(list[0]?.id).toBe('a');
    expect(list[0]?.rating).toBeNull();
    expect(list[0]?.pricePerMinuteMinor).toBeNull();
  });
});

describe('compareRows', () => {
  it('keeps insertion order rather than re-sorting by rank', () => {
    // Re-ordering a comparison because an expert's rating moved by 0.01 would move
    // the row out from under the customer's finger.
    const list = [
      { ...entry('a'), rank: 1 },
      { ...entry('b'), rank: 2 },
      { ...entry('c'), rank: 3 },
    ];
    expect(compareRows(list).map((row) => row.id)).toEqual(['a', 'b', 'c']);
  });

  it('preserves the server’s ranking reasons through persistence', () => {
    const list = readShortlist(serialiseShortlist([entry('a')]));
    expect(list[0]?.reasons).toEqual(['covers the skill you need']);
  });
});