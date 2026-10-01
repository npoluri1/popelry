import next from 'eslint-config-next';

/**
 * @see apps/web/eslint.config.mjs for the flat-config notes.
 *
 * The admin app adds one rule on top: no bare `fetch` from console code. An ops
 * surface holds expert payouts, complaint detail and user records, and an
 * untyped outbound call is the easiest exfiltration channel to add by accident.
 * All backend access goes through the typed client.
 */
const config = [
  ...next,
  {
    ignores: ['.next/**', 'node_modules/**', 'out/**', 'next-env.d.ts'],
  },
  {
    rules: {
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-restricted-globals': [
        'error',
        { name: 'fetch', message: 'Use the typed backend client, not bare fetch.' },
      ],
    },
  },
];

export default config;
