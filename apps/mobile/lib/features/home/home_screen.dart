import 'package:flutter/material.dart';
import 'package:popelry/data/catalog.dart';
import 'package:popelry/features/intake/ask_panel.dart';
import 'package:popelry/features/privacy/privacy_screen.dart';
import 'package:popelry/l10n/app_strings.dart';
import 'package:popelry/theme.dart';
import 'package:popelry/widgets/expert_card.dart';

/// Home screen.
///
/// Order is the product decision: hero, then the ask panel, then the supply
/// (categories, experts, trust). Putting the category grid first turns a
/// problem-first product into a directory, which is the thing FSD 3.1 says not
/// to build.
///
/// One scroll view rather than a router. There is exactly one destination and no
/// back stack; navigation would be scaffolding for screens that do not exist.
class HomeScreen extends StatelessWidget {
  const HomeScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.brand950,
      body: SafeArea(
        bottom: false,
        child: CustomScrollView(
          slivers: <Widget>[
            const SliverToBoxAdapter(child: _Header()),
            SliverToBoxAdapter(
              child: Container(
                decoration: const BoxDecoration(color: AppColors.surfaceSubtle),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    const _Hero(),

                    // The ask panel is pulled up over the hero's lower edge, so
                    // the primary action sits above the fold on a phone.
                    Transform.translate(
                      offset: const Offset(0, -Space.xl),
                      child: const Padding(
                        padding: EdgeInsets.symmetric(horizontal: Space.lg),
                        child: AskPanel(),
                      ),
                    ),

                    const _Section(
                      title: AppStrings.categoriesTitle,
                      subtitle: AppStrings.categoriesSubtitle,
                      child: _CategoryGrid(),
                    ),

                    const _Section(
                      title: AppStrings.expertsTitle,
                      subtitle: AppStrings.expertsSubtitle,
                      child: _ExpertList(),
                    ),

                    const _TrustStrip(),
                    const SizedBox(height: Space.xl),
                    const Center(
                      child: Padding(
                        padding: EdgeInsets.symmetric(horizontal: Space.lg),
                        child: Text(
                          AppStrings.footerNote,
                          textAlign: TextAlign.center,
                          style: TextStyle(fontSize: 10, color: AppColors.textMuted),
                        ),
                      ),
                    ),
                    const SizedBox(height: Space.xl),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Header extends StatelessWidget {
  const _Header();

  @override
  Widget build(BuildContext context) {
    return Container(
      color: AppColors.brand950,
      padding: const EdgeInsets.fromLTRB(Space.lg, Space.sm, Space.lg, Space.md),
      child: Row(
        children: <Widget>[
          Container(
            width: 30,
            height: 30,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: AppColors.brand600,
              borderRadius: BorderRadius.circular(10),
            ),
            child: const Text('✦', style: TextStyle(color: Colors.white, fontSize: 15)),
          ),
          const SizedBox(width: Space.sm),
          const Text(
            AppStrings.appName,
            style: TextStyle(
              color: Colors.white,
              fontWeight: FontWeight.w700,
              fontSize: 18,
              letterSpacing: -0.4,
            ),
          ),
          const Spacer(),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: Space.md, vertical: 4),
            decoration: BoxDecoration(
              border: Border.all(color: const Color(0x47FFFFFF)),
              borderRadius: BorderRadius.circular(999),
            ),
            child: const Text(
              'EN',
              style: TextStyle(color: Color(0xD9FFFFFF), fontSize: 11, fontWeight: FontWeight.w600),
            ),
          ),
          // Data-subject controls (Stage 9). Reached from the header rather than a
          // bottom tab: it is a settings surface, not a primary destination, and
          // burying it would make the right of access hard to find.
          IconButton(
            onPressed: () => Navigator.of(context).push(
              MaterialPageRoute<void>(builder: (_) => const PrivacyScreen()),
            ),
            icon: const Icon(Icons.privacy_tip_outlined, color: Colors.white, size: 20),
            tooltip: AppStrings.privacyTitle,
          ),
        ],
      ),
    );
  }
}

class _Hero extends StatelessWidget {
  const _Hero();

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      decoration: const BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: <Color>[AppColors.brand950, AppColors.brand700, AppColors.brand500],
        ),
      ),
      padding: const EdgeInsets.fromLTRB(Space.lg, Space.lg, Space.lg, Space.xxl),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Container(
            padding: const EdgeInsets.symmetric(horizontal: Space.md, vertical: 5),
            decoration: BoxDecoration(
              color: const Color(0x24FFFFFF),
              border: Border.all(color: const Color(0x4DFFFFFF)),
              borderRadius: BorderRadius.circular(999),
            ),
            child: const Text(
              AppStrings.heroEyebrow,
              style: TextStyle(
                color: Colors.white,
                fontSize: 9,
                fontWeight: FontWeight.w700,
                letterSpacing: 0.8,
              ),
            ),
          ),
          const SizedBox(height: Space.md),
          RichText(
            text: const TextSpan(
              style: TextStyle(
                color: Colors.white,
                fontSize: 27,
                fontWeight: FontWeight.w700,
                height: 1.2,
              ),
              children: <TextSpan>[
                TextSpan(text: AppStrings.heroTitle),
                TextSpan(
                  text: ' ${AppStrings.heroAccent}',
                  style: TextStyle(color: AppColors.accent500),
                ),
              ],
            ),
          ),
          const SizedBox(height: Space.md),
          const Text(
            AppStrings.heroSubtitle,
            style: TextStyle(color: Color(0xD9FFFFFF), fontSize: 14, height: 1.45),
          ),
          const SizedBox(height: Space.lg),
          Container(
            padding: const EdgeInsets.only(top: Space.md),
            decoration: const BoxDecoration(
              border: Border(top: BorderSide(color: Color(0x33FFFFFF))),
            ),
            child: const Row(
              children: <Widget>[
                _HeroStat(value: '5', label: AppStrings.statCategories),
                SizedBox(width: Space.xl),
                _HeroStat(value: '10', label: AppStrings.statLanguages),
                SizedBox(width: Space.xl),
                _HeroStat(value: '2', label: AppStrings.statMarkets),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _HeroStat extends StatelessWidget {
  const _HeroStat({required this.value, required this.label});

  final String value;
  final String label;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Text(
          value,
          style: const TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.w700),
        ),
        Text(
          label.toUpperCase(),
          style: const TextStyle(color: Color(0xB3FFFFFF), fontSize: 10),
        ),
      ],
    );
  }
}

class _Section extends StatelessWidget {
  const _Section({required this.title, required this.subtitle, required this.child});

  final String title;
  final String subtitle;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(Space.lg, Space.lg, Space.lg, 0),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(title, style: Theme.of(context).textTheme.headlineSmall),
          const SizedBox(height: 2),
          Text(subtitle, style: const TextStyle(fontSize: 13, color: AppColors.textMuted)),
          const SizedBox(height: Space.md),
          child,
        ],
      ),
    );
  }
}

class _CategoryGrid extends StatelessWidget {
  const _CategoryGrid();

  @override
  Widget build(BuildContext context) {
    return Column(
      children: <Widget>[
        for (final CategorySeed category in categorySeeds)
          Container(
            width: double.infinity,
            margin: const EdgeInsets.only(bottom: Space.sm),
            padding: const EdgeInsets.all(Space.md),
            decoration: BoxDecoration(
              color: AppColors.surface,
              border: Border.all(color: AppColors.border),
              borderRadius: BorderRadius.circular(16),
            ),
            child: Row(
              children: <Widget>[
                Text(
                  category.glyph,
                  style: const TextStyle(fontSize: 20, color: AppColors.brand700),
                ),
                const SizedBox(width: Space.md),
                Expanded(
                  child: Text(
                    category.title,
                    style: const TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w600,
                      color: AppColors.brand950,
                    ),
                  ),
                ),
                const Icon(Icons.chevron_right, color: AppColors.textMuted),
              ],
            ),
          ),
      ],
    );
  }
}

class _ExpertList extends StatelessWidget {
  const _ExpertList();

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        for (int i = 0; i < expertSeeds.length; i++)
          ExpertCard(expert: expertSeeds[i], tone: i),
        // Said out loud rather than implied: these profiles are the seed in
        // data/catalog.dart and no real expert has been onboarded yet.
        const Text(
          AppStrings.seedNotice,
          style: TextStyle(fontSize: 10, color: AppColors.textMuted),
        ),
      ],
    );
  }
}

class _TrustStrip extends StatelessWidget {
  const _TrustStrip();

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.fromLTRB(Space.lg, Space.xl, Space.lg, 0),
      padding: const EdgeInsets.all(Space.lg),
      decoration: BoxDecoration(
        color: AppColors.surfaceMuted,
        border: Border.all(color: AppColors.border),
        borderRadius: BorderRadius.circular(16),
      ),
      child: const Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            AppStrings.trustTitle,
            style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: AppColors.brand950),
          ),
          SizedBox(height: Space.xs),
          Text(
            AppStrings.trustBody,
            style: TextStyle(fontSize: 12, color: AppColors.textMuted, height: 1.5),
          ),
        ],
      ),
    );
  }
}
