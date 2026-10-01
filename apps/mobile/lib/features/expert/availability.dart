/// Expert availability — the Flutter counterpart of
/// `apps/web/src/lib/expert-profile.ts` and `apps/mobile-rn/src/availability.ts`.
///
/// `GET /v1/experts/{id}/availability` is the read side of Stage 5's slot
/// enforcement: the server refuses a `SCHEDULED` booking outside an expert's
/// windows, and this is how a customer sees those windows before choosing.
///
/// Parsing and ordering are pure and exported so they are testable without a
/// device or a service. Non-negotiable rule 1 holds here as everywhere: nothing
/// in this file computes a price, a duration or a booking state, and
/// [nextAvailableSlots] never invents a window the server did not return.
library;

import 'package:popelry/core/api_client.dart';

class AvailabilitySlot {
  const AvailabilitySlot({
    required this.start,
    required this.end,
    required this.available,
  });

  /// ISO 8601, exactly as the server sent it. Never reformatted into a claim.
  final String start;
  final String end;
  final bool available;

  /// Lenient: a row with no parseable start is the caller's to drop, not an
  /// exception that fails a whole section.
  static AvailabilitySlot? tryFromJson(Object? value) {
    if (value is! Map) return null;
    final map = value.cast<String, dynamic>();

    final start = _firstString(map, const <String>['start', 'starts_at', 'slot_start']);
    if (start == null || start.isEmpty) return null;

    final end = _firstString(map, const <String>['end', 'ends_at']) ?? start;
    // Absent means available; only an explicit false marks it unavailable.
    final available = map['available'] != false;

    return AvailabilitySlot(start: start, end: end, available: available);
  }

  static String? _firstString(Map<String, dynamic> map, List<String> keys) {
    for (final key in keys) {
      final value = map[key];
      if (value is String && value.isNotEmpty) return value;
    }
    return null;
  }
}

/// Parses the availability envelope.
///
/// Both `data.slots` and a bare `data` array are accepted, because the contract
/// pins the concept ("recurring weekly slots plus the self-expiring presence
/// window") and not the exact shape. A window that closed more than a minute ago
/// is dropped here; the minute of grace absorbs clock skew between device and
/// server, and it cuts the other way — it would show a slot that just ended, not
/// hide one that is open.
List<AvailabilitySlot> parseAvailability(Object? payload, {DateTime? now}) {
  final clock = now ?? DateTime.now();
  final map = payload is Map ? payload.cast<String, dynamic>() : const <String, dynamic>{};
  final data = map['data'];

  final Object? rows;
  if (data is Map && data['slots'] is List) {
    rows = data['slots'];
  } else if (data is List) {
    rows = data;
  } else {
    rows = null;
  }
  if (rows is! List) return const <AvailabilitySlot>[];

  final slots = <AvailabilitySlot>[];
  for (final row in rows) {
    final slot = AvailabilitySlot.tryFromJson(row);
    if (slot == null) continue;

    final startMs = DateTime.tryParse(slot.start)?.toUtc().millisecondsSinceEpoch;
    if (startMs != null && startMs + 60000 < clock.toUtc().millisecondsSinceEpoch) {
      continue;
    }
    slots.add(slot);
  }
  return slots;
}

/// The next few bookable windows, in the order the server sent them.
///
/// Presentation only. It filters and takes the first [count]; it never creates,
/// merges or shifts a slot, and it never decides a slot is bookable — the booking
/// endpoint still does, and still refuses a taken one.
List<AvailabilitySlot> nextAvailableSlots(
  List<AvailabilitySlot> slots, {
  int count = 5,
  DateTime? from,
}) {
  final clock = from ?? DateTime.now();
  final cutoff = clock.toUtc().millisecondsSinceEpoch - 60000;

  final result = <AvailabilitySlot>[];
  for (final slot in slots) {
    if (!slot.available) continue;
    final startMs = DateTime.tryParse(slot.start)?.toUtc().millisecondsSinceEpoch;
    if (startMs != null && startMs < cutoff) continue;
    result.add(slot);
    if (result.length >= count) break;
  }
  return result;
}

/// Reads an expert's availability. Never throws: availability is an optional
/// section, and no slots is a real state — the expert may simply be fully booked.
class ExpertAvailabilityRepository {
  const ExpertAvailabilityRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  Future<List<AvailabilitySlot>> fetch(String expertId) async {
    try {
      final rows = await _client.getList('/v1/experts/$expertId/availability');
      return parseAvailability(<String, Object?>{'data': rows});
    } on ApiException {
      return const <AvailabilitySlot>[];
    }
  }
}
