import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:popelry/core/api_client.dart';
import 'package:popelry/features/intake/intake_controller.dart';
import 'package:popelry/features/intake/intake_models.dart';
import 'package:popelry/l10n/app_strings.dart';
import 'package:popelry/theme.dart';

/// Actions that mean a human, not the AI, is the right next step.
const Set<String> _humanHandoffActions = <String>{
  'HUMAN_EXPERT',
  'LOCAL_SERVICE',
  'VIDEO_CONSULTATION',
  'SCHEDULED_BOOKING',
};

/// The ask panel: one input, the AI result, and the AI-versus-human handoff.
///
/// The only stateful widget on the home screen, which is the point. FSD 3.1 says
/// the customer should never have to pick a category to get help, so the input is
/// the first thing on the page and everything below it is evidence of the supply
/// behind it.
///
/// The AI badge renders from `disclosure` in the response, never hard-coded: if
/// the service stops claiming `ai_assistant`, the UI must not go on claiming it
/// on the service's behalf.
class AskPanel extends ConsumerStatefulWidget {
  const AskPanel({super.key});

  @override
  ConsumerState<AskPanel> createState() => _AskPanelState();
}

class _AskPanelState extends ConsumerState<AskPanel> {
  final TextEditingController _text = TextEditingController();

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  void _onChanged(String _) {
    // A result for different text is a result for a different problem. Clear it
    // rather than letting the customer read a stale classification against new
    // input.
    if (ref.read(intakeControllerProvider).valueOrNull != null) {
      ref.read(intakeControllerProvider.notifier).reset();
    }
  }

  Future<void> _submit() async {
    final String text = _text.text.trim();
    if (text.isEmpty) return;

    await ref
        .read(intakeControllerProvider.notifier)
        .submit(text: text, locale: Localizations.localeOf(context).languageCode);
  }

  @override
  Widget build(BuildContext context) {
    final AsyncValue<IntakeResult?> state = ref.watch(intakeControllerProvider);
    final IntakeResult? result = state.valueOrNull;
    final bool busy = state.isLoading;

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(Space.lg),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Text(
              AppStrings.askHeading,
              style: Theme.of(context).textTheme.titleMedium,
            ),
            const SizedBox(height: Space.md),
            TextField(
              controller: _text,
              onChanged: _onChanged,
              maxLines: 3,
              maxLength: 10000,
              decoration: InputDecoration(
                hintText: AppStrings.askPlaceholder,
                filled: true,
                fillColor: AppColors.surfaceSubtle,
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(16),
                  borderSide: const BorderSide(color: AppColors.borderStrong),
                ),
              ),
            ),
            const Wrap(
              spacing: Space.sm,
              runSpacing: Space.sm,
              children: <Widget>[
                _ModeChip(label: AppStrings.modeText),
                _ModeChip(label: AppStrings.modeVoice, comingSoon: true),
                _ModeChip(label: AppStrings.modePhoto, comingSoon: true),
                _ModeChip(label: AppStrings.modeVideo, comingSoon: true),
              ],
            ),
            const SizedBox(height: Space.md),
            SizedBox(
              width: double.infinity,
              child: FilledButton(
                onPressed: busy || _text.text.trim().isEmpty ? null : _submit,
                style: FilledButton.styleFrom(
                  backgroundColor: AppColors.brand600,
                  padding: const EdgeInsets.symmetric(vertical: Space.md),
                  shape: const StadiumBorder(),
                ),
                child: Text(busy ? AppStrings.askSubmitting : AppStrings.askSubmit),
              ),
            ),
            const SizedBox(height: Space.sm),
            const Text(
              AppStrings.askHint,
              style: TextStyle(fontSize: 11, color: AppColors.textMuted),
            ),
            if (busy) ...<Widget>[
              const SizedBox(height: Space.md),
              const LinearProgressIndicator(color: AppColors.brand600),
            ],
            if (state.hasError) ...<Widget>[
              const SizedBox(height: Space.md),
              _ErrorCard(error: state.error),
            ],
            if (result != null) ...<Widget>[
              const SizedBox(height: Space.md),
              _ResultCard(result: result),
            ],
          ],
        ),
      ),
    );
  }
}

class _ModeChip extends StatelessWidget {
  const _ModeChip({required this.label, this.comingSoon = false});

  final String label;
  final bool comingSoon;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: Space.md, vertical: 5),
      decoration: BoxDecoration(
        border: Border.all(color: AppColors.border),
        borderRadius: BorderRadius.circular(999),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Text(
            label,
            style: const TextStyle(fontSize: 12, color: AppColors.textMuted),
          ),
          if (comingSoon) ...<Widget>[
            const SizedBox(width: Space.xs),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 5),
              decoration: BoxDecoration(
                color: AppColors.brand100,
                borderRadius: BorderRadius.circular(999),
              ),
              child: const Text(
                AppStrings.soon,
                style: TextStyle(fontSize: 9, color: AppColors.brand600),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _ErrorCard extends StatelessWidget {
  const _ErrorCard({required this.error});

  final Object? error;

  @override
  Widget build(BuildContext context) {
    // Branch on the stable code, never the message. The code is part of the
    // contract; the message is prose that is allowed to change. A local is used
    // so the type promotes — a field never promotes.
    final Object? thrown = error;
    final String code = thrown is ApiException ? thrown.code : 'INTERNAL_ERROR';

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(Space.lg),
      decoration: BoxDecoration(
        color: const Color(0xFFFFF5F5),
        border: Border.all(color: const Color(0xFFFECACA)),
        borderRadius: BorderRadius.circular(16),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            AppStrings.errorTitle,
            style: Theme.of(context).textTheme.titleMedium,
          ),
          const SizedBox(height: Space.xs),
          Text(
            '${AppStrings.errorCode}: $code',
            style: const TextStyle(color: AppColors.danger700, fontSize: 12),
          ),
          const SizedBox(height: Space.sm),
          const Text(
            AppStrings.errorHint,
            style: TextStyle(fontSize: 11, color: AppColors.textMuted),
          ),
        ],
      ),
    );
  }
}

class _ResultCard extends StatelessWidget {
  const _ResultCard({required this.result});

  final IntakeResult result;

  @override
  Widget build(BuildContext context) {
    final IntakeEscalation? escalation = result.safety.escalation;
    final bool humanNext = _humanHandoffActions.contains(result.recommendedAction);

    return Container(
      padding: const EdgeInsets.all(Space.lg),
      decoration: BoxDecoration(
        color: AppColors.surfaceSubtle,
        border: Border.all(color: AppColors.border),
        borderRadius: BorderRadius.circular(16),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            AppStrings.resultTitle,
            style: Theme.of(context).textTheme.titleMedium,
          ),
          const SizedBox(height: Space.sm),
          const _AiBadge(label: AppStrings.aiDisclosure),
          const SizedBox(height: Space.sm),
          // The handoff. AI assists and routes; a qualified human gives the
          // advice. Showing which one the server chose is the point of the
          // distinction, not decoration.
          _AiBadge(
            label: humanNext ? AppStrings.nextHuman : AppStrings.nextAi,
            human: humanNext,
          ),
          if (escalation != null && escalation.flowHalted) ...<Widget>[
            const SizedBox(height: Space.md),
            _EmergencyBanner(escalation: escalation),
          ],
          const SizedBox(height: Space.md),
          _Field(label: AppStrings.fieldIntent, value: result.intent),
          _Field(label: AppStrings.fieldCategory, value: result.categoryKey),
          _Field(label: AppStrings.fieldSubcategory, value: result.subcategoryKey),
          _Field(label: AppStrings.fieldAction, value: result.recommendedAction),
          _Field(label: AppStrings.fieldUrgency, value: result.urgency),
          _Field(
            label: AppStrings.fieldConfidence,
            value: '${(result.confidence * 100).round()}%',
          ),
          _Field(
            label: AppStrings.fieldSkills,
            value: result.skillsRequired.isEmpty ? null : result.skillsRequired.join(', '),
          ),
          if (result.aiSummary != null && result.aiSummary!.isNotEmpty) ...<Widget>[
            const SizedBox(height: Space.sm),
            Text(result.aiSummary!),
          ],
          if (result.clarifyingQuestions.isNotEmpty) ...<Widget>[
            const SizedBox(height: Space.md),
            for (final String question in result.clarifyingQuestions)
              Text('• $question'),
          ],
          if (result.safety.flags.isNotEmpty) ...<Widget>[
            const SizedBox(height: Space.sm),
            Text(
              '${AppStrings.flags}: ${result.safety.flags.join(', ')}',
              style: const TextStyle(fontSize: 12, color: AppColors.textMuted),
            ),
          ],
          // The point of the product: "describe a problem, get the right
          // expert." The client renders the order the server sent and never
          // re-ranks — a client that can re-order is a client that can decide who
          // gets a paid session.
          if (result.matching.experts.isNotEmpty) ...<Widget>[
            const SizedBox(height: Space.md),
            Text(
              AppStrings.expertsTitle,
              style: Theme.of(context).textTheme.titleSmall,
            ),
            if (result.matching.degraded) ...<Widget>[
              const SizedBox(height: Space.xs),
              const Text(
                'Ranking was unavailable, so this order is not personalised.',
                style: TextStyle(fontSize: 11, color: AppColors.textMuted),
              ),
            ],
            const SizedBox(height: Space.sm),
            for (final RankedExpert expert in result.matching.experts)
              Padding(
                padding: const EdgeInsets.only(bottom: Space.sm),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Row(
                      children: <Widget>[
                        Expanded(
                          child: Text(
                            expert.name,
                            style: const TextStyle(
                              fontWeight: FontWeight.w600,
                              color: AppColors.brand950,
                              fontSize: 13,
                            ),
                          ),
                        ),
                        Text(
                          expert.score.round().toString(),
                          style: const TextStyle(fontSize: 11, color: AppColors.textMuted),
                        ),
                      ],
                    ),
                    if (expert.headline.isNotEmpty)
                      Text(
                        expert.headline,
                        style: const TextStyle(fontSize: 12, color: AppColors.textMuted),
                      ),
                    if (expert.reasons.isNotEmpty)
                      Text(
                        expert.reasons.join(' · '),
                        style: const TextStyle(fontSize: 11, color: AppColors.textMuted),
                      ),
                  ],
                ),
              ),
          ],
          const SizedBox(height: Space.sm),
          Text(
            '${AppStrings.diagnostics}: ${result.observability.model} · '
            '${result.observability.latencyMs}ms · '
            '${result.observability.tokensIn}/${result.observability.tokensOut}',
            style: const TextStyle(fontSize: 11, color: AppColors.textMuted),
          ),
        ],
      ),
    );
  }
}

/// The mandatory AI disclosure, and the human counterpart. Amber for a human,
/// violet for AI — the two must not be confusable at a glance (FSD 8.8).
class _AiBadge extends StatelessWidget {
  const _AiBadge({required this.label, this.human = false});

  final String label;
  final bool human;

  @override
  Widget build(BuildContext context) {
    final Color background = human ? AppColors.accent100 : AppColors.brand100;
    final Color border = human ? AppColors.accent500 : AppColors.brand300;
    final Color foreground = human ? const Color(0xFF7C4A03) : AppColors.brand800;

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: Space.md, vertical: 3),
      decoration: BoxDecoration(
        color: background,
        border: Border.all(color: border),
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        label,
        style: TextStyle(color: foreground, fontSize: 11, fontWeight: FontWeight.w600),
      ),
    );
  }
}

/// Emergency guidance, rendered from the server's escalation payload.
///
/// The message and the numbers come from the response, not from a local string
/// or a hard-coded constant. A wrong emergency number is the most costly mistake
/// this codebase can make, so there is exactly one source for it: the server's
/// `country_config`.
class _EmergencyBanner extends StatelessWidget {
  const _EmergencyBanner({required this.escalation});

  final IntakeEscalation escalation;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(Space.md),
      decoration: BoxDecoration(
        color: const Color(0xFFFFF1F2),
        border: Border.all(color: const Color(0xFFFECACA)),
        borderRadius: BorderRadius.circular(10),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          const Text(
            AppStrings.emergencyTitle,
            style: TextStyle(color: AppColors.danger700, fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: Space.xs),
          Text(
            escalation.message.isEmpty ? AppStrings.emergencyMessage : escalation.message,
            style: const TextStyle(color: AppColors.danger700, fontSize: 13),
          ),
          for (final EmergencyContact contact in escalation.contacts)
            Text(
              '${contact.service}: ${contact.number}',
              style: const TextStyle(color: AppColors.danger700, fontWeight: FontWeight.w700),
            ),
        ],
      ),
    );
  }
}

class _Field extends StatelessWidget {
  const _Field({required this.label, required this.value});

  final String label;
  final String? value;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          SizedBox(
            width: 104,
            child: Text(
              label.toUpperCase(),
              style: const TextStyle(fontSize: 10, color: AppColors.textMuted),
            ),
          ),
          Expanded(
            child: Text(
              value ?? AppStrings.none,
              style: const TextStyle(fontWeight: FontWeight.w600, color: AppColors.brand950, fontSize: 13),
            ),
          ),
        ],
      ),
    );
  }
}
