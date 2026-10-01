/// Consultation cost estimator (E1) — the Flutter counterpart of
/// `apps/web/src/lib/pricing.ts` and `apps/mobile-rn/src/pricing.ts`.
///
/// `GET /v1/pricing/estimate` resolves the rate a booking will charge, before any
/// booking exists. This reads it and renders it; it never computes a price. That is
/// non-negotiable rule 1 — a client-computed quote can drift from the charge the
/// moment tax or a rule applies.
///
/// Parsing and formatting are pure and exported so they are testable without a
/// device or a service.
library;

import 'package:popelry/core/api_client.dart';

class PriceEstimate {
  const PriceEstimate({
    required this.expertId,
    required this.pricingModel,
    required this.unitPriceMinor,
    required this.quantity,
    required this.grossMinor,
    required this.taxMinor,
    required this.totalMinor,
    required this.currency,
    required this.source,
    required this.resolvedFrom,
  });

  final String expertId;
  final String pricingModel;
  final int unitPriceMinor;
  final int quantity;
  final int grossMinor;
  final int taxMinor;
  final int totalMinor;
  final String currency;
  final String source;
  final String resolvedFrom;
}

int _asInt(Object? value, [int fallback = 0]) {
  if (value is int) return value;
  if (value is num && value.isFinite) return value.toInt();
  return fallback;
}

String _asString(Object? value, [String fallback = '']) =>
    value is String ? value : fallback;

/// Parses the estimate envelope. `null` when the expert id is missing or the total
/// is not a number — an estimate with no amount cannot be rendered honestly.
PriceEstimate? parseEstimate(Object? payload) {
  final map = payload is Map ? payload.cast<String, dynamic>() : const <String, dynamic>{};
  final data = map['data'];
  final row = data is Map ? data.cast<String, dynamic>() : const <String, dynamic>{};

  final expertId = _asString(row['expert_id']);
  if (expertId.isEmpty) return null;
  if (row['total_minor'] is! num) return null;

  return PriceEstimate(
    expertId: expertId,
    pricingModel: _asString(row['pricing_model'], 'PER_MINUTE'),
    unitPriceMinor: _asInt(row['unit_price_minor']),
    quantity: _asInt(row['quantity']),
    grossMinor: _asInt(row['gross_minor']),
    taxMinor: _asInt(row['tax_minor']),
    totalMinor: _asInt(row['total_minor']),
    currency: _asString(row['currency'], 'INR'),
    source: _asString(row['source'], 'expert_pricing'),
    resolvedFrom: _asString(row['resolved_from'], 'expert_default'),
  );
}

const Map<String, String> _currencySymbols = <String, String>{
  'INR': '₹',
  'SGD': 'S\$',
  'USD': '\$',
  'EUR': '€',
};

/// Formats a minor-unit amount.
///
/// Divides by 100 — rendering 75000 as `₹75000` instead of `₹750` is the bug this
/// guards against. Falls back to the currency code when there is no symbol.
String formatMinor(int minor, String currency) {
  final double major = minor / 100;
  final bool whole = major == major.roundToDouble();
  final String number = whole ? major.toStringAsFixed(0) : major.toStringAsFixed(2);

  // Group the integer part in threes.
  final List<String> parts = number.split('.');
  final String integer = parts.first;
  final StringBuffer grouped = StringBuffer();
  for (int i = 0; i < integer.length; i++) {
    final int fromEnd = integer.length - i;
    grouped.write(integer[i]);
    if (fromEnd > 1 && (fromEnd - 1) % 3 == 0) grouped.write(',');
  }
  final String amount =
      parts.length > 1 ? '$grouped.${parts[1]}' : grouped.toString();

  final String symbol = _currencySymbols[currency] ?? '';
  return symbol.isNotEmpty ? '$symbol$amount' : '$currency $amount';
}

/// Reads an expert's estimate. Never throws: a profile with no published rate is a
/// real state, and the caller renders nothing rather than a placeholder number.
class PricingRepository {
  const PricingRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  Future<PriceEstimate?> estimate(String expertId, {int minutes = 30}) async {
    try {
      final body = await _client.get(
        '/v1/pricing/estimate',
        query: <String, dynamic>{'expert_id': expertId, 'minutes': minutes},
      );
      return parseEstimate(<String, Object?>{'data': body});
    } on ApiException {
      return null;
    }
  }
}
