import 'package:flutter_test/flutter_test.dart';
import 'package:popelry/core/consultation_timer.dart';

/// The timer is display-only, and the tests exist to keep it that way.
///
/// The server bills from its own timestamps. Every assertion here is about what
/// the customer sees, never about an amount, because a class that can produce a
/// billable number from a client clock is a revenue bug that only appears once
/// someone notices a 3-second consultation billed at 300.
void main() {
  final DateTime serverStart = DateTime.utc(2026, 1, 1, 10, 0, 0);

  group('ConsultationTimer', () {
    test('is idle until started, and shows no elapsed time', () {
      final ConsultationTimer timer = ConsultationTimer(
        startedAtServerOffset: serverStart,
      );

      expect(timer.isRunning, isFalse);
      expect(timer.displayElapsed, Duration.zero);
    });

    test('counts from the server timestamp, not from the device', () {
      // `start` takes the server's instant. The device's own clock is only used
      // for the offset correction.
      final ConsultationTimer timer = ConsultationTimer(
        startedAtServerOffset: serverStart,
      );
      timer.start(serverStart);
      timer.stop(serverStart.add(const Duration(seconds: 90)));

      expect(timer.displayElapsed, const Duration(seconds: 90));
      expect(timer.isRunning, isFalse);
    });

    test('a device clock ahead of the server never produces a negative timer', () {
      // A clock skew must not render "-00:07". Clamping at zero is the only
      // sane display, and it keeps the label formatter from printing a sign.
      final ConsultationTimer timer = ConsultationTimer(
        startedAtServerOffset: serverStart,
      );
      timer.start(serverStart.add(const Duration(minutes: 5)));

      expect(timer.displayElapsed, Duration.zero);
      expect(timer.displayElapsed.isNegative, isFalse);
    });

    test('is running between start and stop', () {
      final ConsultationTimer timer = ConsultationTimer(
        startedAtServerOffset: serverStart,
      );

      timer.start(serverStart);
      expect(timer.isRunning, isTrue);

      timer.stop(serverStart.add(const Duration(minutes: 1)));
      expect(timer.isRunning, isFalse);
    });

    test('formats minutes and seconds', () {
      final ConsultationTimer timer = ConsultationTimer(
        startedAtServerOffset: serverStart,
      );
      timer.start(serverStart);
      timer.stop(serverStart.add(const Duration(minutes: 1, seconds: 5)));

      expect(timer.displayElapsedLabel, '01:05');
    });

    test('adds an hours segment only once an hour has passed', () {
      final ConsultationTimer timer = ConsultationTimer(
        startedAtServerOffset: serverStart,
      );
      timer.start(serverStart);
      timer.stop(serverStart.add(const Duration(hours: 1, minutes: 1, seconds: 1)));

      expect(timer.displayElapsedLabel, '01:01:01');
    });

    test('advisory elapsed is the display value, never an independent one', () {
      // `advisoryElapsed` exists so a UI can show a duration without reaching for
      // a second clock. If it ever diverged from the display value, one of the
      // two would be wrong and nobody would know which.
      final ConsultationTimer timer = ConsultationTimer(
        startedAtServerOffset: serverStart,
      );
      timer.start(serverStart);
      timer.stop(serverStart.add(const Duration(seconds: 42)));

      expect(timer.advisoryElapsed, timer.displayElapsed);
    });
  });
}
