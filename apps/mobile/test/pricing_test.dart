import 'package:flutter_test/flutter_test.dart';
import 'package:popelry/features/expert/pricing.dart';

/// Contract tests for the cost estimator (E1).
///
/// The Flutter mirror of `apps/web/src/lib/pricing.test.ts` and
/// `apps/mobile-rn/src/pricing.test.ts`. They pin the two failures that reach a
/// customer: an estimate shown when the server sent none, and minor units
/// rendered as major (₹75,000 for a ₹750 rate).
void main() {
  group('parseEstimate', () {
    test('parses the estimate envelope', () {
      final estimate = parseEstimate(<String, Object?>{
        'success': true,
        'data': <String, Object?>{
          'expert_id': 'e1',
          'pricing_model': 'PER_MINUTE',
          'unit_price_minor': 2500,
          'quantity': 30,
          'gross_minor': 75000,
          'tax_minor': 0,
          'total_minor': 75000,
          'currency': 'INR',
          'source': 'expert_pricing',
          'resolved_from': 'expert_default',
        },
      });
      expect(estimate, isNotNull);
      expect(estimate!.totalMinor, 75000);
      expect(estimate.currency, 'INR');
      expect(estimate.pricingModel, 'PER_MINUTE');
    });

    test('returns null when the expert id is missing', () {
      expect(parseEstimate(<String, Object?>{'data': <String, Object?>{'total_minor': 1}}), isNull);
    });

    test('returns null when the total is not a number, rather than showing free', () {
      expect(
        parseEstimate(<String, Object?>{
          'data': <String, Object?>{'expert_id': 'e1'},
        }),
        isNull,
      );
      expect(
        parseEstimate(<String, Object?>{
          'data': <String, Object?>{'expert_id': 'e1', 'total_minor': 'lots'},
        }),
        isNull,
      );
    });
  });

  group('formatMinor', () {
    test('divides minor units by 100', () {
      expect(formatMinor(75000, 'INR'), '₹750');
    });

    test('groups thousands', () {
      expect(formatMinor(15000000, 'INR'), '₹150,000');
    });

    test('keeps two decimals when fractional', () {
      expect(formatMinor(50, 'SGD'), 'S\$0.50');
    });

    test('falls back to the currency code without a symbol', () {
      expect(formatMinor(1000, 'XYZ'), 'XYZ 10');
    });
  });
}
