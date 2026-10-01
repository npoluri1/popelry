import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

/**
 * Guards the ops-console security posture.
 *
 * The admin console shows expert payouts, complaint detail and user records, so
 * its two load-bearing rules are that it is never indexed and never cached.
 * Both are declared in `next.config.mjs` as header values, where a well-meaning
 * tidy-up can remove them with no failing test and no visible symptom until a
 * search engine has already crawled the console.
 *
 * The file is read rather than imported: it is an `.mjs` config, and pulling it
 * through the TypeScript program or the Next config loader to assert on two
 * string values would test the loader, not the posture.
 */
const CONFIG_SOURCE = readFileSync(new URL('../../next.config.mjs', import.meta.url), 'utf8');

describe('admin console headers', () => {
  it('is never indexed', () => {
    expect(CONFIG_SOURCE).toContain('X-Robots-Tag');
    expect(CONFIG_SOURCE).toContain('noindex, nofollow, noarchive');
  });

  it('is never cached', () => {
    expect(CONFIG_SOURCE).toContain('Cache-Control');
    expect(CONFIG_SOURCE).toContain('no-store, private');
  });

  it('cannot be framed', () => {
    expect(CONFIG_SOURCE).toContain('X-Frame-Options');
    expect(CONFIG_SOURCE).toContain('DENY');
  });

  it('does not leak a referrer to the pages it links to', () => {
    expect(CONFIG_SOURCE).toContain('no-referrer');
  });
});
