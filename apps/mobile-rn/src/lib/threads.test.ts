import { describe, expect, it } from 'vitest';

import {
  MAX_TURN_CHARS,
  THREAD_TITLE_CHARS,
  THREADS_LIMIT,
  appendTurn,
  latestExperts,
  readThreads,
  serialiseThreads,
  sortThreads,
  startThread,
  threadId,
  threadResumeText,
  threadTitle,
  turnCount,
  withCategory,
  type Thread,
} from './threads';

const AT = '2026-01-01T10:00:00.000Z';
const LATER = '2026-01-02T10:00:00.000Z';

const ask = 'My air conditioner is not cooling and the compressor clicks when it starts';

/**
 * Ported from the web client's `threads.test.ts`. A case started on the web and
 * resumed on mobile (and vice versa) has to read the same way, so the pure
 * thread logic is shared byte-for-byte and the tests must agree.
 */
describe('threadTitle', () => {
  it('uses the customer’s own words when they are short enough', () => {
    expect(threadTitle('Tap drips under the sink')).toBe('Tap drips under the sink');
  });

  it('collapses whitespace, so a pasted paragraph gets one usable row', () => {
    expect(threadTitle('Tap   drips\n\nunder the sink')).toBe('Tap drips under the sink');
  });

  it('cuts on a word boundary rather than mid-word', () => {
    const source = 'The bedroom window will not close properly and the latch is loose';
    const title = threadTitle(source);
    expect(title.endsWith('…')).toBe(true);

    // The precise property: what survives is a prefix of the source, and the
    // character immediately after it is a space. That is what "cut on a word
    // boundary" means. Asserting the title merely does not end in a lowercase
    // letter would be wrong — a title may legitimately end in a short complete
    // word, and the fragment case is the one worth catching.
    const kept = title.slice(0, -1);
    expect(source.startsWith(kept)).toBe(true);
    expect(source[kept.length]).toBe(' ');
    expect(title.length).toBeLessThanOrEqual(THREAD_TITLE_CHARS + 1);
  });

  it('hard-cuts a single unbroken token, where there is no boundary to cut on', () => {
    // 'a'.repeat(80) has no space in it, so falling back to a hard cut is the
    // only option. The title is still bounded, which is the property that matters.
    expect(threadTitle('a'.repeat(80)).length).toBeLessThanOrEqual(THREAD_TITLE_CHARS + 1);
  });

  it('falls back to a label for text that is only whitespace', () => {
    expect(threadTitle('   ')).toBe('Untitled request');
  });
});

describe('threadId', () => {
  it('is derived from the first request, so resuming lands on the same thread', () => {
    // This is the property the whole feature rests on. A random id would fork a
    // second thread every time the customer came back, and the case history would
    // scatter across the list instead of accumulating.
    expect(threadId(ask)).toBe(threadId(ask));
  });

  it('ignores case and whitespace, because those are the same request', () => {
    expect(threadId('Tap   Drips')).toBe(threadId('tap drips'));
  });

  it('separates different cases', () => {
    expect(threadId('Tap drips')).not.toBe(threadId('Socket sparks'));
  });
});

describe('startThread', () => {
  it('anchors the thread on the verbatim first request', () => {
    const thread = startThread(ask, AT);
    expect(thread?.originalText).toBe(ask);
    expect(thread?.status).toBe('open');
    expect(turnCount(thread!)).toBe(1);
  });

  it('refuses empty text rather than opening a blank case', () => {
    expect(startThread('   ', AT)).toBeNull();
  });
});

describe('appendTurn', () => {
  const base = startThread(ask, AT)!;

  it('marks a thread matched once the server returned experts', () => {
    // This is what makes the list scannable: a case with a next step looks
    // different from a case that dead-ended, without opening either.
    const matched = appendTurn(base, { kind: 'match', text: 'Matched 3 experts', expertIds: ['a', 'b'], at: LATER });
    expect(matched.status).toBe('matched');
  });

  it('keeps a thread matched when a later turn is not itself a match', () => {
    const matched = appendTurn(base, { kind: 'match', text: 'Matched 3 experts', expertIds: ['a'], at: LATER });
    const followUp = appendTurn(matched, { kind: 'clarify', text: 'It stopped again', at: LATER });
    expect(followUp.status).toBe('matched');
  });

  it('truncates an over-long turn rather than growing the payload', () => {
    const thread = appendTurn(base, { kind: 'ask', text: 'x'.repeat(9_000), at: LATER });
    expect(thread.turns[1]?.text).toHaveLength(MAX_TURN_CHARS);
  });

  it('copies the expert list rather than aliasing the caller’s array', () => {
    const ids = ['a', 'b'];
    const thread = appendTurn(base, { kind: 'match', text: 'Matched', expertIds: ids, at: LATER });
    ids.push('c');
    expect(thread.turns[1]?.expertIds).toHaveLength(2);
  });

  it('never mutates the thread it was given', () => {
    appendTurn(base, { kind: 'match', text: 'Matched', expertIds: ['a'], at: LATER });
    expect(turnCount(base)).toBe(1);
    expect(base.status).toBe('open');
  });
});

describe('withCategory', () => {
  it('files the classifier’s key against the thread', () => {
    expect(withCategory(startThread(ask, AT)!, 'HOME_SERVICES').categoryKey).toBe('HOME_SERVICES');
  });

  it('returns the same thread when nothing changed', () => {
    const thread = withCategory(startThread(ask, AT)!, 'HOME_SERVICES');
    expect(withCategory(thread, 'HOME_SERVICES')).toBe(thread);
  });
});

describe('threadResumeText', () => {
  it('resends the original when nothing was added', () => {
    expect(threadResumeText(startThread(ask, AT)!)).toBe(ask);
  });

  it('sends the original and the follow-ups, so the AI sees the case', () => {
    const thread = appendTurn(startThread(ask, AT)!, {
      kind: 'ask',
      text: 'It is worse after the filter was replaced',
      at: LATER,
    });
    const resumed = threadResumeText(thread);
    expect(resumed).toContain(ask);
    expect(resumed).toContain('It is worse after the filter was replaced');
  });

  it('keeps the original at the front even when the budget is tight', () => {
    // Deliberately the opposite trade-off from the clarification builder. There,
    // the first sentence is the problem and is protected; here the recent turns
    // are what changed and the original is the thing to sacrifice.
    let thread = startThread('Original problem statement', AT)!;
    for (let index = 0; index < 20; index += 1) {
      thread = appendTurn(thread, { kind: 'ask', text: `Update number ${index}`, at: LATER });
    }
    const resumed = threadResumeText(thread, 200);
    expect(resumed.startsWith('Original problem statement')).toBe(true);
    expect(resumed).toContain('Update number 19');
  });

  it('excludes the opening ask from the follow-up block, so the request is not sent twice', () => {
    const thread = appendTurn(startThread(ask, AT)!, { kind: 'ask', text: 'A distinct follow-up', at: LATER });
    const resumed = threadResumeText(thread);
    expect(resumed.split(ask).length - 1).toBe(1);
  });

  it('respects the character budget', () => {
    let thread = startThread('Original', AT)!;
    for (let index = 0; index < 30; index += 1) {
      thread = appendTurn(thread, { kind: 'ask', text: 'y'.repeat(1_000), at: LATER });
    }
    expect(threadResumeText(thread, 500).length).toBeLessThanOrEqual(500);
  });
});

describe('latestExperts', () => {
  it('returns the most recent match', () => {
    let thread = appendTurn(startThread(ask, AT)!, { kind: 'match', text: 'a', expertIds: ['a'], at: LATER });
    thread = appendTurn(thread, { kind: 'match', text: 'b', expertIds: ['b', 'c'], at: LATER });
    expect(latestExperts(thread)).toEqual(['b', 'c']);
  });

  it('returns nothing for a case that never matched', () => {
    expect(latestExperts(startThread(ask, AT)!)).toEqual([]);
  });
});

describe('sortThreads', () => {
  it('puts the most recently updated case first', () => {
    const older = appendTurn(startThread('Older', AT)!, { kind: 'ask', text: 'x', at: AT });
    const newer = appendTurn(startThread('Newer', AT)!, { kind: 'ask', text: 'x', at: LATER });
    expect(sortThreads([older, newer]).map((thread) => thread.title)).toEqual(['Newer', 'Older']);
  });
});

describe('readThreads', () => {
  const thread = appendTurn(startThread(ask, AT)!, { kind: 'match', text: 'Matched', expertIds: ['a'], at: LATER });

  it('round-trips', () => {
    expect(readThreads(serialiseThreads([thread]))).toEqual([thread]);
  });

  it('returns an empty list on corrupt input rather than throwing', () => {
    expect(readThreads('{broken')).toEqual([]);
    expect(readThreads('null')).toEqual([]);
    expect(readThreads('{"a":1}')).toEqual([]);
    expect(readThreads(null)).toEqual([]);
    expect(readThreads('x'.repeat(200_000))).toEqual([]);
  });

  it('drops a thread with no original text, which could never be resumed', () => {
    const raw = JSON.stringify([{ id: 'th_x', title: 'No text' }, thread]);
    expect(readThreads(raw)).toHaveLength(1);
  });

  it('de-duplicates by id, so a re-saved thread does not appear twice', () => {
    expect(readThreads(JSON.stringify([thread, thread]))).toHaveLength(1);
  });

  it('caps the list', () => {
    const many = Array.from({ length: THREADS_LIMIT + 5 }, (_unused, index) =>
      startThread(`Distinct problem number ${index}`, AT)!,
    );
    expect(readThreads(serialiseThreads(many))).toHaveLength(THREADS_LIMIT);
  });

  it('rebuilds a missing opening turn rather than rendering a thread that cannot resume', () => {
    const raw = JSON.stringify([{ originalText: 'My tap is dripping', createdAt: AT, turns: [] }]);
    const [restored] = readThreads(raw);
    expect(restored?.turns).toHaveLength(1);
    expect(threadResumeText(restored as Thread)).toContain('My tap is dripping');
  });
});