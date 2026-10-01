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
  final ColorScheme scheme = ColorScheme.fromSeed(
    seedColor: AppColors.brand600,
    brightness: Brightness.light,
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
