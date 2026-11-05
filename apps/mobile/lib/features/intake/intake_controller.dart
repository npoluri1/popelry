import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:popelry/core/api_client.dart';
// The API client provider lives in core, not here: it is shared by every feature
// that talks to the backend, and this feature is not its owner.
import 'package:popelry/core/providers.dart';
import 'package:popelry/features/intake/intake_models.dart';
import 'package:popelry/features/intake/intake_repository.dart';

final intakeRepositoryProvider = Provider<IntakeRepository>(
  (ref) => IntakeRepository(client: ref.watch(apiClientProvider)),
);

final intakeControllerProvider = AsyncNotifierProvider<IntakeController, IntakeResult?>(
  IntakeController.new,
);

/// Owns the state of one intake request.
///
/// `AsyncNotifier` rather than a `StateProvider` holding a flag: the three
/// states that matter — idle, in flight, failed — are the ones `AsyncValue`
/// already models, and re-implementing them by hand is how a spinner gets stuck
/// on after an error.
class IntakeController extends AsyncNotifier<IntakeResult?> {
  /// Idle. No request has been made.
  @override
  Future<IntakeResult?> build() async => null;

  Future<void> submit({required String text, required String locale}) async {
    state = const AsyncLoading<IntakeResult?>();

    try {
      final IntakeResult result = await ref
          .read(intakeRepositoryProvider)
          .intake(text: text, locale: locale);
      state = AsyncData<IntakeResult?>(result);
    } on ApiException catch (error, stackTrace) {
      // An emergency is a `422 EMERGENCY_DETECTED`, not a success with a flag: the
      // normal flow genuinely is not happening. It is rendered as the one thing
      // the customer needs to see (the local numbers) rather than as a red error
      // box that buries them — so it is lifted out of the error envelope here,
      // once, instead of in the widget.
      if (error.code == 'EMERGENCY_DETECTED') {
        final IntakeEscalation? escalation =
            IntakeEscalation.fromJson(error.details['escalation']);
        if (escalation != null) {
          state = AsyncData<IntakeResult?>(
            IntakeResult.emergency(
              escalation: escalation,
              disclosure: error.details['disclosure'] as String? ?? 'ai_assistant',
            ),
          );
          return;
        }
      }

      // Everything else stays an error state with the exception preserved, so the
      // screen can branch on `error.code` rather than parsing a message.
      state = AsyncError<IntakeResult?>(error, stackTrace);
    } catch (error, stackTrace) {
      state = AsyncError<IntakeResult?>(error, stackTrace);
    }
  }

  /// Clears the last result. Used when the input changes, so a stale
  /// classification is never shown against new text.
  void reset() {
    state = const AsyncData<IntakeResult?>(null);
  }
}
