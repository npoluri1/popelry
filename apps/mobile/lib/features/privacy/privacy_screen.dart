import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:popelry/core/api_client.dart';
import 'package:popelry/core/config.dart';
import 'package:popelry/core/providers.dart';
import 'package:popelry/features/privacy/privacy_repository.dart';
import 'package:popelry/l10n/app_strings.dart';
import 'package:popelry/theme.dart';

/// True only when a development token is configured.
///
/// Mirrors the web app's `devAuthEnabled()` gate. Export and erasure act on a
/// verified identity and nothing else, so without a session they can only fail;
/// the screen tells the truth up front rather than offering a dead button.
final privacyEnabledProvider = Provider<bool>((ref) => AppConfig.local.hasDevAuth);

final privacyRepositoryProvider = Provider<PrivacyRepository>(
  (ref) => PrivacyRepository(ref.watch(apiClientProvider)),
);

/// Data-subject controls — Stage 9.
///
/// The right of access (export) and the right to be forgotten (erasure). Erasure
/// is two-step and inline: a native confirm dialog on a screen whose whole job is
/// to make an irreversible choice leaves no room to say what is kept and why.
class PrivacyScreen extends ConsumerStatefulWidget {
  const PrivacyScreen({super.key});

  @override
  ConsumerState<PrivacyScreen> createState() => _PrivacyScreenState();
}

class _PrivacyScreenState extends ConsumerState<PrivacyScreen> {
  bool _exporting = false;
  bool _erasing = false;
  bool _confirming = false;
  String? _exportReference;
  String? _eraseReference;
  bool _alreadyErased = false;
  String? _error;

  /// Seeds the dev token when the seam is configured, so the API client's
  /// interceptor attaches it. A no-op in any build that did not pass one.
  Future<void> _ensureDevelopmentToken() async {
    if (AppConfig.local.hasDevAuth) {
      await ref
          .read(apiClientProvider)
          .seedDevelopmentToken(AppConfig.devToken);
    }
  }

  Future<void> _export() async {
    setState(() {
      _exporting = true;
      _error = null;
      _exportReference = null;
    });
    try {
      await _ensureDevelopmentToken();
      final result = await ref.read(privacyRepositoryProvider).requestExport();
      setState(() => _exportReference = result['request_id'] as String? ?? '');
    } catch (error) {
      setState(() => _error = _describe(error, AppStrings.privacyExportError));
    } finally {
      setState(() => _exporting = false);
    }
  }

  Future<void> _erase() async {
    setState(() {
      _erasing = true;
      _error = null;
    });
    try {
      await _ensureDevelopmentToken();
      // A stable machine reason, never prose: the backend records this verbatim
      // and never interprets it, so an auditable fixed value beats a sentence.
      final result = await ref
          .read(privacyRepositoryProvider)
          .requestErasure(AppStrings.privacyEraseReason);
      setState(() {
        _confirming = false;
        _eraseReference = result['request_id'] as String? ?? '';
        _alreadyErased = result['already_erased'] == true;
      });
    } catch (error) {
      setState(() => _error = _describe(error, AppStrings.privacyEraseError));
    } finally {
      setState(() => _erasing = false);
    }
  }

  /// Uses the backend message when it sent one, and the localised fallback otherwise.
  String _describe(Object error, String fallback) {
    if (error is ApiException && error.message.isNotEmpty) return error.message;
    return fallback;
  }

  @override
  Widget build(BuildContext context) {
    final enabled = ref.watch(privacyEnabledProvider);

    return Scaffold(
      appBar: AppBar(title: const Text(AppStrings.privacyTitle)),
      body: ListView(
        padding: const EdgeInsets.all(Space.lg),
        children: <Widget>[
          const Text(
            AppStrings.privacySubtitle,
            style: TextStyle(fontSize: 13, color: AppColors.textMuted, height: 1.5),
          ),
          const SizedBox(height: Space.lg),

          if (!enabled) ...<Widget>[
            const _Card(
              child: Text(
                AppStrings.privacyDisabledNotice,
                style: TextStyle(fontSize: 13, color: AppColors.textMuted, height: 1.5),
              ),
            ),
            const SizedBox(height: Space.lg),
          ],

          _Card(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(AppStrings.privacyExportTitle, style: Theme.of(context).textTheme.headlineSmall),
                const SizedBox(height: Space.xs),
                const Text(
                  AppStrings.privacyExportDescription,
                  style: TextStyle(fontSize: 13, color: AppColors.textMuted, height: 1.5),
                ),
                const SizedBox(height: Space.md),
                FilledButton(
                  onPressed: (!enabled || _exporting) ? null : _export,
                  child: Text(
                    _exporting ? AppStrings.privacyExportWorking : AppStrings.privacyExportCta,
                  ),
                ),
                if (_exportReference != null) ...<Widget>[
                  const SizedBox(height: Space.sm),
                  Text(
                    '${AppStrings.privacyExportSuccess} '
                    '${AppStrings.privacyReference}: $_exportReference',
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.success600,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(height: Space.lg),

          _Card(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(AppStrings.privacyEraseTitle, style: Theme.of(context).textTheme.headlineSmall),
                const SizedBox(height: Space.xs),
                const Text(
                  AppStrings.privacyEraseDescription,
                  style: TextStyle(fontSize: 13, color: AppColors.textMuted, height: 1.5),
                ),
                const SizedBox(height: Space.sm),
                // The warning is always visible, not only inside the confirmation:
                // someone reading this to decide should not have to press a button
                // to learn that financial records are kept.
                const Text(
                  AppStrings.privacyEraseWarning,
                  style: TextStyle(
                    fontSize: 12,
                    color: AppColors.danger700,
                    fontWeight: FontWeight.w600,
                    height: 1.5,
                  ),
                ),
                const SizedBox(height: Space.md),
                if (_eraseReference != null)
                  Text(
                    '${_alreadyErased ? AppStrings.privacyEraseAlreadyDone : AppStrings.privacyEraseSuccess} '
                    '${AppStrings.privacyReference}: $_eraseReference',
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.success600,
                      fontWeight: FontWeight.w600,
                    ),
                  )
                else if (_confirming) ...<Widget>[
                  const Text(
                    AppStrings.privacyEraseConfirm,
                    style: TextStyle(
                      fontSize: 13,
                      color: AppColors.brand950,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: Space.sm),
                  Row(
                    children: <Widget>[
                      FilledButton(
                        style: FilledButton.styleFrom(backgroundColor: AppColors.danger600),
                        onPressed: _erasing ? null : _erase,
                        child: Text(
                          _erasing
                              ? AppStrings.privacyEraseWorking
                              : AppStrings.privacyEraseConfirmCta,
                        ),
                      ),
                      const SizedBox(width: Space.sm),
                      OutlinedButton(
                        onPressed: _erasing ? null : () => setState(() => _confirming = false),
                        child: const Text(AppStrings.privacyEraseCancel),
                      ),
                    ],
                  ),
                ] else
                  OutlinedButton(
                    onPressed: enabled ? () => setState(() => _confirming = true) : null,
                    child: const Text(AppStrings.privacyEraseCta),
                  ),
              ],
            ),
          ),

          if (_error != null) ...<Widget>[
            const SizedBox(height: Space.lg),
            Text(
              _error!,
              style: const TextStyle(
                fontSize: 13,
                color: AppColors.danger700,
                fontWeight: FontWeight.w600,
              ),
            ),
          ],
        ],
      ),
    );
  }
}

/// A bordered surface, matching the web app's `.card`.
class _Card extends StatelessWidget {
  const _Card({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(Space.lg),
      decoration: BoxDecoration(
        color: AppColors.surface,
        border: Border.all(color: AppColors.border),
        borderRadius: BorderRadius.circular(16),
      ),
      child: child,
    );
  }
}
