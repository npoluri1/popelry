import 'package:flutter/material.dart';
import 'package:popelry/data/catalog.dart';
import 'package:popelry/features/expert/availability.dart';
import 'package:popelry/features/expert/availability_strip.dart';
import 'package:popelry/l10n/app_strings.dart';
import 'package:popelry/theme.dart';

/// Expert card.
///
/// Rating, sessions and repeat rate are given the same visual weight on purpose.
/// A single star rating is the easiest number on a marketplace to game; the
/// FSD's answer is a composite score where the parts are visible, so the card
/// shows the parts.
///
/// `tone` cycles by position rather than by expert id, so two cards side by side
/// never share a gradient and the rail does not read as one repeated card.
class ExpertCard extends StatelessWidget {
  const ExpertCard({
    super.key,
    required this.expert,
    required this.tone,
    this.slots,
  });

  final ExpertSeed expert;
  final int tone;

  /// The next windows, once the caller has read them. Optional because the card
  /// is also rendered from the bundled seed, where no availability exists — and a
  /// card that invents a time is worse than one that shows none.
  final List<AvailabilitySlot>? slots;

  @override
  Widget build(BuildContext context) {
    final List<Color> gradient = avatarGradients[tone % avatarGradients.length];
    final String rate = formatRupeesPerMinute(expert.rateInMinor);

    return Container(
      margin: const EdgeInsets.only(bottom: Space.md),
      padding: const EdgeInsets.all(Space.lg),
      decoration: BoxDecoration(
        color: AppColors.surface,
        border: Border.all(color: AppColors.border),
        borderRadius: BorderRadius.circular(16),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Stack(
                clipBehavior: Clip.none,
                children: <Widget>[
                  Container(
                    width: 54,
                    height: 54,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      gradient: LinearGradient(colors: gradient),
                      shape: BoxShape.circle,
                    ),
                    child: Text(
                      initialsFor(expert),
                      style: const TextStyle(
                        color: Colors.white,
                        fontWeight: FontWeight.w700,
                        fontSize: 16,
                      ),
                    ),
                  ),
                  Positioned(
                    right: 0,
                    bottom: 0,
                    child: Container(
                      width: 15,
                      height: 15,
                      decoration: BoxDecoration(
                        color: expert.availableNow
                            ? AppColors.success600
                            : AppColors.textMuted,
                        shape: BoxShape.circle,
                        border: Border.all(color: AppColors.surface, width: 2),
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(width: Space.md),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Row(
                      children: <Widget>[
                        Flexible(
                          child: Text(
                            expert.name,
                            style: const TextStyle(
                              fontWeight: FontWeight.w700,
                              fontSize: 16,
                              color: AppColors.brand950,
                            ),
                          ),
                        ),
                        if (expert.identityVerified) ...<Widget>[
                          const SizedBox(width: Space.xs),
                          const Icon(Icons.verified, size: 14, color: AppColors.success600),
                          const SizedBox(width: 2),
                          const Text(
                            AppStrings.verified,
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w600,
                              color: AppColors.success600,
                            ),
                          ),
                        ],
                      ],
                    ),
                    Text(
                      expert.headline,
                      style: const TextStyle(fontSize: 13, color: AppColors.textMuted),
                    ),
                    const SizedBox(height: Space.xs),
                    Text(
                      expert.availableNow ? AppStrings.availableNow : AppStrings.bookAhead,
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                        color: expert.availableNow
                            ? AppColors.success600
                            : AppColors.textMuted,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: Space.md),
          Wrap(
            spacing: Space.sm,
            runSpacing: Space.sm,
            children: <Widget>[
              for (final String skill in expert.skills.take(3)) _Chip(label: skillLabel(skill)),
            ],
          ),
          const SizedBox(height: Space.sm),
          Text(
            expert.languages.map(languageLabel).join(' · '),
            style: const TextStyle(fontSize: 11, color: AppColors.textMuted),
          ),
          const SizedBox(height: Space.md),
          const Divider(height: 1, color: AppColors.border),
          const SizedBox(height: Space.md),
          Row(
            children: <Widget>[
              _Stat(value: '★ ${expert.rating.toStringAsFixed(2)}', label: AppStrings.ratingLabel),
              _Stat(value: '${expert.sessions}', label: AppStrings.sessions),
              _Stat(
                value: '${(expert.repeatRate * 100).round()}%',
                label: AppStrings.repeat,
              ),
            ],
          ),
          const SizedBox(height: Space.md),
          const Divider(height: 1, color: AppColors.border),
          const SizedBox(height: Space.md),
          Row(
            children: <Widget>[
              Text(
                rate,
                style: const TextStyle(
                  fontSize: 18,
                  fontWeight: FontWeight.w700,
                  color: AppColors.brand950,
                ),
              ),
              const Text(
                AppStrings.perMinute,
                style: TextStyle(fontSize: 13, color: AppColors.textMuted),
              ),
              const Spacer(),
              Text(
                '${AppStrings.responseRate} ${(expert.responseRate * 100).round()}%',
                style: const TextStyle(fontSize: 11, color: AppColors.textMuted),
              ),
            ],
          ),
          if (slots != null) ...<Widget>[
            const SizedBox(height: Space.md),
            const Divider(height: 1, color: AppColors.border),
            const SizedBox(height: Space.md),
            AvailabilityStrip(slots: slots!),
          ],
          const SizedBox(height: Space.md),
          // The three modes are the shape the product will have in Stage 4.
          // Until then each is one honest action, and with no destination screen
          // yet they are rendered as disabled controls rather than dead ones.
          Row(
            children: <Widget>[
              for (final String label in <String>[
                AppStrings.chat,
                AppStrings.audio,
                AppStrings.video,
              ])
                Expanded(
                  child: Padding(
                    padding: const EdgeInsets.only(right: Space.sm),
                    child: OutlinedButton(
                      onPressed: null,
                      style: OutlinedButton.styleFrom(
                        padding: const EdgeInsets.symmetric(vertical: Space.sm),
                        shape: const StadiumBorder(),
                      ),
                      child: Text(
                        label,
                        style: const TextStyle(fontSize: 13),
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ],
      ),
    );
  }
}

class _Chip extends StatelessWidget {
  const _Chip({required this.label});

  final String label;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: Space.md, vertical: 3),
      decoration: BoxDecoration(
        color: AppColors.brand50,
        border: Border.all(color: AppColors.brand100),
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        label,
        style: const TextStyle(fontSize: 11, color: AppColors.brand700, fontWeight: FontWeight.w500),
      ),
    );
  }
}

class _Stat extends StatelessWidget {
  const _Stat({required this.value, required this.label});

  final String value;
  final String label;

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            value,
            style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14, color: AppColors.brand950),
          ),
          Text(
            label.toUpperCase(),
            style: const TextStyle(fontSize: 10, color: AppColors.textMuted),
          ),
        ],
      ),
    );
  }
}
