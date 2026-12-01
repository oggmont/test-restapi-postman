'use strict';
// ESLint (flat config): `make lint`. Three kinds of code:
//   src/runtime/   runs inside the Postman sandbox: `pm`, `_`, `atob`, `require` are its globals
//   src/cases/     Node modules whose given/then functions are copied into the sandbox (`RL`)
//   the rest       plain Node (builder, reporting, scripts, selftests)
const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  { ignores: ['node_modules/', 'reports/', 'collection/', 'newman/'] },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'commonjs', globals: { ...globals.node } },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
      'no-var': 'error',
      'prefer-const': 'error',
      eqeqeq: ['error', 'smart'],
    },
  },
  {
    files: ['src/runtime/**/*.js'],
    languageOptions: {
      sourceType: 'script',
      globals: { pm: 'readonly', _: 'readonly', atob: 'readonly', RL: 'writable', require: 'readonly', console: 'readonly', setTimeout: 'readonly' },
    },
    rules: { 'no-global-assign': 'off', 'no-implicit-globals': 'off' },
  },
  {
    files: ['src/cases/**/*.js'],
    languageOptions: { globals: { RL: 'readonly', pm: 'readonly' } },
  },
];
