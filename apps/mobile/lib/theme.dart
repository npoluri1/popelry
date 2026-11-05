import 'package:flutter/material.dart';

/// Design tokens.
///
/// The same palette as the web and React Native clients, in the same role order,
/// so the three clients read as one product.
///
/// Violet is the brand and the AI signal. Amber is the human signal. They are
/// deliberately far apart in hue: FSD 8.8 requires the customer to always know
/// whether they are dealing with AI or a person, and an interface where those two
/// states share a colour has quietly removed that distinction.
///
/// A token is defined once, here. A hex code that appears twice is a token that
/// is missing.
class AppColors {
  const AppColors._();

  static const Color brand950 = Color(0xFF1E0A4A);
  static const Color brand800 = Color(0xFF4C1D95);
  static const Color brand700 = Color(0xFF6D28D9);
  static const Color brand600 = Color(0xFF7C3AED);
  static const Color brand500 = Color(0xFF8B5CF6);
  static const Color brand300 = Color(0xFFC4B5FD);
  static const Color brand100 = Color(0xFFEDE9FE);
  static const Color brand50 = Color(0xFFF7F5FF);

  static const Color accent600 = Color(0xFFD97706);
  static const Color accent500 = Color(0xFFF59E0B);
  static const Color accent100 = Color(0xFFFEF3C7);

  static const Color success600 = Color(0xFF059669);
  static const Color danger600 = Color(0xFFDC2626);
  static const Color danger700 = Color(0xFFB91C1C);

  static const Color surface = Color(0xFFFFFFFF);
  static const Color surfaceSubtle = Color(0xFFFAF9FF);
  static const Color surfaceMuted = Color(0xFFF3F1FB);

  static const Color text = Color(0xFF1A1633);
  static const Color textMuted = Color(0xFF6B6880);
  static const Color border = Color(0xFFE8E5F2);
  static const Color borderStrong = Color(0xFFD6D1E8);
}

/// Avatar gradients, cycled by position so adjacent cards never match.
const List<List<Color>> avatarGradients = <List<Color>>[
  <Color>[Color(0xFF7C3AED), Color(0xFFA855F7)],
  <Color>[Color(0xFF0E7490), Color(0xFF06B6D4)],
  <Color>[Color(0xFFB45309), Color(0xFFF59E0B)],
  <Color>[Color(0xFF9F1239), Color(0xFFFB7185)],
  <Color>[Color(0xFF047857), Color(0xFF34D399)],
  <Color>[Color(0xFF4338CA), Color(0xFF818CF8)],
];

/// Spacing scale, 4px base.
class Space {
  const Space._();

  static const double xs = 4;
  static const double sm = 8;
  static const double md = 12;
  static const double lg = 16;
  static const double xl = 24;
  static const double xxl = 32;
}

ThemeData buildAppTheme() {
  // The scheme roles are pinned to the tokens rather than left to the seed
  // algorithm: a generated palette drifts, and the violet/amber split is a
  // product signal (FSD 8.8), not a decoration that a tonal palette may decide
  // for us. Secondary is deliberately the human/expert amber, never a violet.
  final ColorScheme scheme = ColorScheme.fromSeed(
    seedColor: AppColors.brand600,
    brightness: Brightness.light,
  ).copyWith(
    primary: AppColors.brand600,
    onPrimary: Colors.white,
    secondary: AppColors.accent500,
    onSecondary: const Color(0xFF442001),
    surface: AppColors.surface,
    onSurface: AppColors.text,
    error: AppColors.danger600,
    onError: Colors.white,
  );

  return ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    scaffoldBackgroundColor: AppColors.surfaceSubtle,
    appBarTheme: const AppBarTheme(
      backgroundColor: AppColors.brand950,
      foregroundColor: Colors.white,
      elevation: 0,
    ),
    cardTheme: CardThemeData(
      color: AppColors.surface,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: const BorderSide(color: AppColors.border),
      ),
    ),
    // Richer, brand-coloured controls. The defaults give a grey button on a
    // violet product, which is the single fastest way for the app to look like
    // it was built from a template.
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: AppColors.brand600,
        foregroundColor: Colors.white,
        padding: const EdgeInsets.symmetric(horizontal: Space.xl, vertical: Space.md),
        textStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: AppColors.brand700,
        side: const BorderSide(color: AppColors.borderStrong),
        padding: const EdgeInsets.symmetric(horizontal: Space.xl, vertical: Space.md),
        textStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: AppColors.surface,
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: AppColors.border),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: AppColors.border),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: AppColors.brand600, width: 2),
      ),
    ),
    textTheme: const TextTheme(
      headlineSmall: TextStyle(
        fontWeight: FontWeight.w700,
        color: AppColors.brand950,
        letterSpacing: -0.4,
      ),
      titleMedium: TextStyle(fontWeight: FontWeight.w700, color: AppColors.brand950),
      bodyMedium: TextStyle(color: AppColors.text, height: 1.45),
      labelSmall: TextStyle(color: AppColors.textMuted),
    ),
  );
}
