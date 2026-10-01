import 'package:flutter/material.dart';
import 'package:popelry/features/expert/availability.dart';
import 'package:popelry/l10n/app_strings.dart';
import 'package:popelry/theme.dart';

/// The next bookable windows for one expert.
///
/// Presentation only: it renders what the server returned, in the server's
/// order, and never derives an extra window. The booking endpoint still refuses a
/// window taken between this render and the tap; the strip exists so that refusal
/// is rare, because the customer picks from windows the expert actually offered.
class AvailabilityStrip extends StatelessWidget {
  const AvailabilityStrip({super.key, required this.slots, this.locale = 'en'});

  final List<AvailabilitySlot> slots;
  final String locale;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Text(
          AppStrings.nextSlots.toUpperCase(),
          style: const TextStyle(
            fontSize: 11,
            fontWeight: FontWeight.w600,
            color: AppColors.textMuted,
            letterSpacing: 0.4,
          ),
        ),
        const SizedBox(height: Space.sm),
        if (slots.isEmpty)
          const Text(
            AppStrings.noSlots,
            style: TextStyle(fontSize: 12, color: AppColors.textMuted),
          )
        else
          Wrap(
            spacing: Space.sm,
            runSpacing: Space.sm,
            children: <Widget>[
              for (final AvailabilitySlot slot in slots)
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: Space.md,
                    vertical: 4,
                  ),
                  decoration: BoxDecoration(
                    color: AppColors.brand50,
                    border: Border.all(color: AppColors.brand100),
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Text(
                    formatSlotLabel(slot.start, locale),
                    style: const TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                      color: AppColors.brand700,
                    ),
                  ),
                ),
            ],
          ),
      ],
    );
  }
}

/// A short local label for one ISO instant.
///
/// Falls back to the raw string when it cannot be parsed rather than rendering
/// "Invalid Date": showing the server's own bytes is honest, and inventing a time
/// is not.
String formatSlotLabel(String start, [String locale = 'en']) {
  final parsed = DateTime.tryParse(start);
  if (parsed == null) return start;

  const List<String> weekdays = <String>[
    'Mon',
    'Tue',
    'Wed',
    'Thu',
    'Fri',
    'Sat',
    'Sun',
  ];
  final local = parsed.toLocal();
  final weekday = weekdays[local.weekday - 1];
  final hour = local.hour.toString().padLeft(2, '0');
  final minute = local.minute.toString().padLeft(2, '0');
  return '$weekday $hour:$minute';
}
