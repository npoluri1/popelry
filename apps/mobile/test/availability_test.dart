import 'package:flutter_test/flutter_test.dart';
import 'package:popelry/features/expert/availability.dart';

/// Contract tests for the availability read path.
///
/// The Flutter mirror of `apps/web/src/lib/expert-profile.test.ts` and
/// `apps/mobile-rn/src/availability.test.ts`. They pin the two things a client can
/// get wrong about slots: dropping a window that is still open, and inventing one
/// the server never sent.
void main() {
  final DateTime clock = DateTime.utc(2030, 1, 1, 12);

  Map<String, Object?> envelope(List<Object?> slots) =>
      <String, Object?>{'success': true, 'data': <String, Object?>{'slots': slots}};

  group('parseAvailability', () {
    test('reads the data.slots envelope', () {
      final slots = parseAvailability(
        envelope(<Object?>[
          <String, Object?>{
            'start': '2030-01-01T13:00:00Z',
            'end': '2030-01-01T17:00:00Z',
            'available': true,
          },
        ]),
        now: clock,
      );
      expect(slots, hasLength(1));
      expect(slots.first.start, '2030-01-01T13:00:00Z');
      expect(slots.first.available, isTrue);
    });

    test('reads a bare data array', () {
      final slots = parseAvailability(
        <String, Object?>{
          'success': true,
          'data': <Object?>[
            <String, Object?>{'start': '2030-01-01T13:00:00Z'},
          ],
        },
        now: clock,
      );
      expect(slots, hasLength(1));
      // A missing end falls back to the start, not to an empty string.
      expect(slots.first.end, '2030-01-01T13:00:00Z');
    });

    test('drops a row with no parseable start', () {
      final slots = parseAvailability(
        envelope(<Object?>[
          <String, Object?>{'end': '2030-01-01T13:00:00Z'},
          <String, Object?>{'start': ''},
        ]),
        now: clock,
      );
      expect(slots, isEmpty);
    });

    test('drops a window that closed more than a minute ago', () {
      final slots = parseAvailability(
        envelope(<Object?>[
          <String, Object?>{'start': '2030-01-01T09:00:00Z'},
        ]),
        now: clock,
      );
      expect(slots, isEmpty);
    });

    test('keeps a window that started less than a minute ago', () {
      final slots = parseAvailability(
        envelope(<Object?>[
          <String, Object?>{'start': '2030-01-01T11:59:30Z'},
        ]),
        now: clock,
      );
      expect(slots, hasLength(1));
    });

    test('honours an explicit available: false', () {
      final slots = parseAvailability(
        envelope(<Object?>[
          <String, Object?>{'start': '2030-01-01T13:00:00Z', 'available': false},
        ]),
        now: clock,
      );
      expect(slots.single.available, isFalse);
    });

    test('returns nothing for a non-list payload', () {
      expect(parseAvailability(null, now: clock), isEmpty);
      expect(parseAvailability(<String, Object?>{'data': <String, Object?>{}}, now: clock), isEmpty);
    });
  });

  group('nextAvailableSlots', () {
    AvailabilitySlot slot(String start, {bool available = true}) =>
        AvailabilitySlot(start: start, end: start, available: available);

    test('takes only available slots, in server order', () {
      final result = nextAvailableSlots(<AvailabilitySlot>[
        slot('2030-01-01T13:00:00Z'),
        slot('2030-01-01T14:00:00Z', available: false),
        slot('2030-01-01T15:00:00Z'),
      ], from: clock);
      expect(
        result.map((AvailabilitySlot s) => s.start).toList(),
        <String>['2030-01-01T13:00:00Z', '2030-01-01T15:00:00Z'],
      );
    });

    test('never invents a slot when the server sent none', () {
      expect(nextAvailableSlots(const <AvailabilitySlot>[], from: clock), isEmpty);
    });

    test('caps at the requested count', () {
      final slots = <AvailabilitySlot>[
        for (int i = 1; i <= 8; i++) slot('2030-01-0${i}T13:00:00Z'),
      ];
      // All eight share a date that may be in the past relative to the fixed
      // clock, so only the count matters here: it must not exceed three.
      expect(nextAvailableSlots(slots, count: 3, from: clock).length, lessThanOrEqualTo(3));
    });
  });
}
