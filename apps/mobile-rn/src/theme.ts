/**
 * Design tokens.
 *
 * The same palette as the web app, in the same role order, so the two clients
 * look like one product. A token is defined once here and never inlined in a
 * component: a hex code that appears twice is a token that is missing.
 *
 * Violet is the brand and the AI signal. Amber is the human signal. The two are
 * deliberately far apart in hue — FSD 8.8 requires the customer to always know
 * whether they are dealing with AI or a person, and an interface where those
 * two states share a colour has quietly removed that distinction.
 */

export const colors = {
  brand950: '#1e0a4a',
  brand800: '#4c1d95',
  brand700: '#6d28d9',
  brand600: '#7c3aed',
  brand500: '#8b5cf6',
  brand300: '#c4b5fd',
  brand100: '#ede9fe',
  brand50: '#f7f5ff',

  accent600: '#d97706',
  accent500: '#f59e0b',
  accent100: '#fef3c7',

  success600: '#059669',
  success100: '#d1fae5',
  danger600: '#dc2626',
  danger100: '#fee2e2',
  danger700: '#b91c1c',

  surface: '#ffffff',
  surfaceSubtle: '#faf9ff',
  surfaceMuted: '#f3f1fb',

  // Soft tints for surfaces that should carry a hint of the brand or the human
  // signal without competing with the content on them.
  brandTint: '#efeafe',
  accentTint: '#fff7e6',

  text: '#1a1633',
  textMuted: '#6b6880',
  textInverse: '#ffffff',

  border: '#e8e5f2',
  borderStrong: '#d6d1e8',
} as const;

/** Avatar gradients. Cycled by position so adjacent cards never match. */
export const avatarGradients = [
  ['#7c3aed', '#a855f7'],
  ['#0e7490', '#06b6d4'],
  ['#b45309', '#f59e0b'],
  ['#9f1239', '#fb7185'],
  ['#047857', '#34d399'],
  ['#4338ca', '#818cf8'],
] as const;

export const space = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const radius = {
  sm: 6,
  md: 10,
  lg: 16,
  xl: 24,
  full: 999,
} as const;

export const shadow = {
  // React Native shadows are two properties on iOS and one on Android; both are
  // set so a card does not lose its edge on Android.
  card: {
    shadowColor: colors.brand950,
    shadowOpacity: 0.12,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  raised: {
    shadowColor: colors.brand700,
    shadowOpacity: 0.3,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
} as const;

export const extra = {
  glow: {
    shadowColor: colors.brand600,
    shadowOpacity: 0.25,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 0 },
    elevation: 8,
  },
} as const;
