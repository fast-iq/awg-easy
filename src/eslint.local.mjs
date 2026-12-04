// Temporary local-only lint config (CPU can't run nuxt prepare → no generated
// .nuxt/eslint.config.mjs). Delete after CI validates; CI uses the real one.
import tsParser from './node_modules/.pnpm/@typescript-eslint+parser@8.70.1_eslint@10.16.0_jiti@2.7.0_supports-color@10.2.2__supports-color@10.2.2_typescript@5.9.3/node_modules/@typescript-eslint/parser/dist/index.js';

export default [
  { ignores: ['**/*.d.ts', '**/node_modules/**', '.nuxt/**', '.output/**'] },
  {
    files: ['**/*.ts', '**/*.mts', '**/*.cts'],
    languageOptions: {
      parser: tsParser,
      parserOptions: { ecmaVersion: 'latest', sourceType: 'module' },
    },
    plugins: {
      '@typescript-eslint': {
        rules: {
          // inert stubs so in-file eslint-disable directives resolve
          'no-unused-vars': { create: () => ({}) },
          'no-explicit-any': { create: () => ({}) },
        },
      },
    },
    rules: {
      'no-undef': 'off',
      'no-dupe-keys': 'error',
      'no-dupe-args': 'error',
      'no-unreachable': 'error',
      'no-cond-assign': 'error',
      'no-constant-condition': 'warn',
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-obj-calls': 'error',
      'no-sparse-arrays': 'error',
      'use-isnan': 'error',
      'valid-typeof': 'error',
    },
  },
];
