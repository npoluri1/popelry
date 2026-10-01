import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { routing } from '../i18n/routing';

/**
 * Localisation is where a product quietly breaks two promises at once.
 *
 * FSD §2 is explicit: "Never silently translate legal or safety instructions — always show the
 * original." That is a compliance requirement, not a style preference, so it is enforced here as a
 * test rather than left to reviewer discipline. A translated emergency instruction tells a user in
 * a second language to do the wrong thing; a translated refund policy is a legally different offer
 * from the one the business approved. Neither is recoverable by a later fix, because the wrong text
 * already reached a user.
 *
 * The second promise is that a missing translation degrades to readable English and never leaks a
 * raw key. `next-intl` will happily render `booking.state.PAID` on screen if a catalogue is missing
 * the entry, so key parity is asserted per locale rather than trusted to the generator.
 */

const messagesDir = join(process.cwd(), 'src/messages');
const manifestPath = join(process.cwd(), '../../packages/i18n/locales/manifest.json');

type Catalogue = Record<string, unknown>;

const flatten = (obj: Catalogue, prefix = '', out: Record<string, unknown> = {}): Record<string, unknown> => {
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) flatten(value as Catalogue, path, out);
    else out[path] = value;
  }
  return out;
};

const readCatalogue = (locale: string): Record<string, unknown> => {
  const raw = readFileSync(join(messagesDir, `${locale}.json`), 'utf8');
  return flatten(JSON.parse(raw) as Catalogue);
};

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
  defaultLocale: string;
  locales: string[];
  pendingLocales: string[];
  authoritativeKeys: string[];
  markets: Record<string, { locales: string[]; currency: string }>;
};

const en = readCatalogue('en');

/** Locales that actually ship a catalogue, i.e. excluding `pendingLocales`. */
const catalogueFiles = readdirSync(messagesDir)
  .filter((f) => f.endsWith('.json'))
  .map((f) => f.replace(/\.json$/, ''))
  .filter((l) => l !== manifest.defaultLocale);

const catalogues = new Map(catalogueFiles.map((l) => [l, readCatalogue(l)]));

describe('locale manifest', () => {
  it('agrees with next-intl routing', () => {
    // Two sources of truth for "which locales exist" is how /kn 404s in production while every
    // test still passes. The manifest is the wider contract (markets, authority); routing is what
    // the router actually serves, and the router wins on URLs — so they must be the same list.
    expect([...routing.locales].sort()).toEqual([...manifest.locales].sort());
  });

  it('keeps every declared locale either translated or explicitly pending', () => {
    // The FSD requires readable English as the degradation path, not a raw key. A locale that is
    // neither translated nor listed here is indistinguishable from one that was forgotten.
    for (const locale of manifest.locales) {
      const accountedFor =
        locale === manifest.defaultLocale || catalogueFiles.includes(locale) || manifest.pendingLocales.includes(locale);
      expect(accountedFor, `locale "${locale}" has no catalogue and is not in pendingLocales`).toBe(true);
    }
  });

  it('does not claim a pending locale is translated', () => {
    for (const locale of manifest.pendingLocales) {
      expect(catalogues.has(locale), `${locale} is pending but has a catalogue — clear the flag`).toBe(false);
    }
  });
});

describe('every locale exposes the same keys as English', () => {
  // next-intl renders a missing key as its dotted path. Asserting the fallback is English text
  // rather than asserting absence of the key is deliberate: partial translation is allowed, a raw
  // key on screen is not.
  for (const [locale, catalogue] of catalogues) {
    it(`${locale} has no key English does not`, () => {
      const orphans = Object.keys(catalogue).filter((k) => !(k in en));
      expect(orphans, `orphan keys in ${locale}.json: ${orphans.join(', ')}`).toEqual([]);
    });

    it(`${locale} has no key missing from English`, () => {
      const gaps = Object.keys(en).filter((k) => !(k in catalogue));
      expect(gaps, `missing keys in ${locale}.json: ${gaps.join(', ')}`).toEqual([]);
    });
  }
});

describe('legal and safety strings stay in the original language', () => {
  // The load-bearing assertion of this file. If this fails, a compliance review is required before
  // the change ships, because the FSD does not permit a translation of these strings at all.
  for (const [locale, catalogue] of catalogues) {
    it(`${locale} does not translate an authoritative string`, () => {
      const drifted = manifest.authoritativeKeys.filter((key) => catalogue[key] !== en[key]);
      expect(
        drifted,
        `authoritative keys translated in ${locale}.json (FSD §2 — these must stay English): ${drifted.join(', ')}`,
      ).toEqual([]);
    });
  }

  it('marks every safety and legal key as authoritative', () => {
    // A new `legal.*` or `safety.*` string is the dangerous case: it looks like ordinary content,
    // ships untranslated by default, and is easy to leave out of the list. Deriving the expected
    // set from en.json means a new key cannot be added without this test noticing.
    const namespaces = Object.keys(en).filter((k) => /^(legal|safety)\./.test(k));
    const unlisted = namespaces.filter((k) => !manifest.authoritativeKeys.includes(k));
    expect(unlisted, `new legal/safety keys not marked authoritative: ${unlisted.join(', ')}`).toEqual([]);
  });

  it('resolves every authoritative key to non-empty English text', () => {
    // Guards the other direction: an authoritative key pointing at "" or undefined would be
    // "identical across locales" while showing the user nothing at all.
    for (const key of manifest.authoritativeKeys) {
      expect(en[key], `authoritative key ${key} is absent from en.json`).toBeTypeOf('string');
      expect(String(en[key]).trim().length, `authoritative key ${key} is empty`).toBeGreaterThan(0);
    }
  });
});

describe('market coverage', () => {
  it('covers both FSD launch markets', () => {
    // FSD §1: two countries, and both must be servable. A market with no locale is a market that
    // 404s at the first page load.
    expect(Object.keys(manifest.markets).sort()).toEqual(['IN', 'SG']);
  });

  it('gives every market a working locale', () => {
    for (const [code, market] of Object.entries(manifest.markets)) {
      expect(market.locales.length, `${code} has no locales`).toBeGreaterThan(0);
      for (const locale of market.locales) {
        expect(manifest.locales, `${code} references undeclared locale ${locale}`).toContain(locale);
      }
    }
  });

  it('includes the default locale in every market so a market never starts untranslated', () => {
    for (const [code, market] of Object.entries(manifest.markets)) {
      expect(market.locales, `${code} cannot serve ${manifest.defaultLocale}`).toContain(manifest.defaultLocale);
    }
  });
});

describe('placeholder integrity', () => {
  // ICU placeholders survive translation as typos surprisingly often, and a dropped {count} renders
  // "considered  experts" rather than failing loudly. The reverse — a placeholder in a translation
  // that English does not have — is how injection of stray data into the UI starts.
  for (const [locale, catalogue] of catalogues) {
    it(`${locale} uses exactly the placeholders English declares`, () => {
      const names = (s: unknown) => new Set(String(s).match(/\{(\w+)\}/g) ?? []);
      const mismatched: string[] = [];
      for (const key of Object.keys(en)) {
        if (typeof en[key] !== 'string' || typeof catalogue[key] !== 'string') continue;
        const expected = [...names(en[key])].sort().join(',');
        const actual = [...names(catalogue[key])].sort().join(',');
        if (expected !== actual) mismatched.push(`${key} (en: [${expected}] vs ${locale}: [${actual}])`);
      }
      expect(mismatched, `placeholder mismatch in ${locale}.json: ${mismatched.join('; ')}`).toEqual([]);
    });
  }
});
