import 'package:flutter_test/flutter_test.dart';
import 'package:popelry/data/catalog.dart';

/// The seed is rendered as if it were real, so its shape is pinned.
///
/// These are the Flutter mirror of `apps/mobile-rn/src/data/catalog.test.ts` and
/// assert the same invariants, because the two clients render the same rows. They
/// catch the failures that produce a plausible-looking card that is wrong: a
/// rating outside the star range, a skill key outside the taxonomy, or a missing
/// rate rendering as a wrong number.
void main() {
  group('category seeds', () {
    test('matches the web, React Native and database key set', () {
      expect(
        categorySeeds.map((CategorySeed category) => category.key).toList(),
        <String>[
          'AI_TECHNOLOGY',
          'CAREER_EDUCATION',
          'HOME_SERVICES',
          'AUTO',
          'FASHION_INTERIOR',
        ],
      );
    });

    test('every category has a title and a glyph', () {
      for (final CategorySeed category in categorySeeds) {
        expect(category.title.trim(), isNotEmpty, reason: category.key);
        expect(category.glyph.trim(), isNotEmpty, reason: category.key);
      }
    });
  });

  group('expert seeds', () {
    test('has at least one available expert to show', () {
      expect(
        expertSeeds.any((ExpertSeed expert) => expert.availableNow),
        isTrue,
      );
    });

    test('ids are unique', () {
      final List<String> ids =
          expertSeeds.map((ExpertSeed expert) => expert.id).toList();
      expect(ids.toSet().length, ids.length);
    });

    test('ratings and rates stay in range', () {
      for (final ExpertSeed expert in expertSeeds) {
        expect(expert.rating, inInclusiveRange(0, 5), reason: expert.id);
        expect(expert.repeatRate, inInclusiveRange(0, 1), reason: expert.id);
        expect(expert.responseRate, inInclusiveRange(0, 1), reason: expert.id);
        expect(expert.rateInMinor, greaterThan(0), reason: expert.id);
        expect(expert.rateSgMinor, greaterThan(0), reason: expert.id);
      }
    });

    test('every skill key has a display label', () {
      for (final ExpertSeed expert in expertSeeds) {
        for (final String skill in expert.skills) {
          expect(skillLabel(skill), isNot(skill), reason: skill);
        }
      }
    });

    test('every language code has a display label', () {
      for (final ExpertSeed expert in expertSeeds) {
        for (final String code in expert.languages) {
          expect(languageLabel(code), isNot(code), reason: code);
        }
      }
    });
  });

  group('formatRupeesPerMinute', () {
    test('divides minor units exactly once', () {
      // ₹20.00/min is stored as 2000 paise.
      expect(formatRupeesPerMinute(2000), '\u20B920');
    });

    test('never returns a fraction or NaN for a zero rate', () {
      expect(formatRupeesPerMinute(0), '\u20B90');
      expect(formatRupeesPerMinute(99), '\u20B90');
    });
  });

  group('initialsFor', () {
    test('derives at most two letters from a full name', () {
      for (final ExpertSeed expert in expertSeeds) {
        expect(initialsFor(expert), matches(RegExp(r'^[A-Z]{1,2}$')), reason: expert.name);
      }
    });

    test('falls back to a placeholder for a blank name', () {
      // An avatar with no letters reads as a broken image, so the helper is
      // required to return something renderable rather than an empty string.
      expect(initialsFor(_blankExempt), '?');
    });
  });

  group('lookup fallbacks', () {
    test('an unmapped key falls back to the key itself', () {
      expect(skillLabel('not_a_skill'), 'not_a_skill');
      expect(languageLabel('xx'), 'xx');
      expect(languageLabel('te'), 'Telugu');
    });
  });
}

/// A deliberately malformed expert, built inline so the fallback path is covered
/// without adding a bad row to the shipped seed.
final ExpertSeed _blankExempt = const ExpertSeed(
  id: 'exp_blank',
  name: '   ',
  headline: '',
  skills: <String>[],
  languages: <String>[],
  rating: 0,
  sessions: 0,
  repeatRate: 0,
  availableNow: false,
  identityVerified: false,
  responseRate: 0,
  rateInMinor: 0,
  rateSgMinor: 0,
);
