import next from 'eslint-config-next';

/**
 * Flat config, ESLint CLI.
 *
 * `next lint` is deprecated and removed in Next 16, and it is interactive on a
 * fresh checkout — in CI that means a job hanging on a prompt instead of
 * failing. The CLI reads this file and never asks anything.
 *
 * Only core ESLint rules are configured here. `eslint-config-next` 16 already
 * ships native flat config with the TypeScript plugin and parser wired in;
 * re-declaring them here fails with "Cannot redefine plugin @typescript-eslint",
 * and a rule object that references them without declaring them fails with
 * "could not find plugin". Letting the shipped config own TypeScript rules and
 * adding only what is missing avoids both.
 */
const config = [
  ...next,
  {
    ignores: ['.next/**', 'node_modules/**', 'out/**', 'next-env.d.ts'],
  },
  {
    rules: {
      // Message catalogues are data, not code, but the rule is cheap and a
      // translated string is a plausible injection carrier.
      'no-eval': 'error',
      'no-implied-eval': 'error',
    },
  },
];

export default config;
