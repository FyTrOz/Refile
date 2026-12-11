// Refile : règles ESLint (serveur Node, interface Svelte, tests).
import js from '@eslint/js';
import svelte from 'eslint-plugin-svelte';
import globals from 'globals';

export default [
  { ignores: ['dist/', 'node_modules/', 'maquettes/', 'data/', 'coverage/'] },
  js.configs.recommended,
  ...svelte.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.node },
    },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'prefer-const': 'error',
    },
  },
  {
    files: ['client/**/*.js', 'client/**/*.svelte', 'client/**/*.svelte.js'],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    // Les props Svelte se déclarent avec let { … } = $props() : règle adaptée aux runes.
    files: ['**/*.svelte'],
    rules: { 'prefer-const': 'off', 'svelte/prefer-const': 'error' },
  },
  {
    files: ['client/src/lib/qr.js'],
    rules: { 'no-var': 'off', 'prefer-const': 'off' },
  },
];
