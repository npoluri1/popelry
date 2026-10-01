import { describe, expect, it } from 'vitest';

import { CATEGORY_SEEDS, findCategory } from './categories';

/**
 * These tests guard the contract between the build-time seed and the URL space.
 *
 * `generateStaticParams` renders one page per seed key at build time. A seed key
 * that is malformed, duplicated, or does not match the `^[A-Z0-9_]+$` pattern
 * either fails the build or produces a route the backend cannot resolve. Neither
 * fails loudly at runtime, which is why it is pinned here.
 */
describe('category seeds', () => {
  it('every seed key is a valid database key', () => {
    for (const seed of CATEGORY_SEEDS) {
      expect(seed.key, seed.key).toMatch(/^[A-Z0-9_]+$/);
    }
  });

  it('seed keys are unique', () => {
    const keys = CATEGORY_SEEDS.map((seed) => seed.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('every seed has a title and a description', () => {
    // The title is rendered into a page heading and the description into a meta
    // tag. An empty one produces a blank heading, not an error.
    for (const seed of CATEGORY_SEEDS) {
      expect(seed.title.trim().length, seed.key).toBeGreaterThan(0);
      expect(seed.description.trim().length, seed.key).toBeGreaterThan(0);
    }
  });

  it('contains the Wave 1 categories', () => {
    const keys = CATEGORY_SEEDS.map((seed) => seed.key);
    expect(keys).toContain('AI_TECHNOLOGY');
    expect(keys).toContain('CAREER_EDUCATION');
  });
});

describe('findCategory', () => {
  it('resolves a known key', () => {
    expect(findCategory('AI_TECHNOLOGY')?.key).toBe('AI_TECHNOLOGY');
  });

  it('returns undefined for an unknown but well-formed key', () => {
    expect(findCategory('NOT_A_REAL_CATEGORY')).toBeUndefined();
  });

  it('rejects a malformed key before any lookup', () => {
    // These values reach the backend as path segments. A slug, a traversal
    // attempt and an injection payload must all be refused by shape, so an
    // unvalidated value never becomes a query.
    expect(findCategory('ai-technology')).toBeUndefined();
    expect(findCategory('../../etc/passwd')).toBeUndefined();
    expect(findCategory("'; DROP TABLE categories; --")).toBeUndefined();
    expect(findCategory('')).toBeUndefined();
  });
});
