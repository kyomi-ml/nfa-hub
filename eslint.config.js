import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['node_modules/**', 'build/**', 'dist/**', 'web/dist/**', '.npm-cache/**', '.git/**'] },
  {
    ...js.configs.recommended,
    files: ['src/**/*.js', 'test/**/*.js', 'scripts/**/*.mjs', 'web/vite.config.js', 'eslint.config.js', 'e2e/**/*.js', 'playwright.config.js'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: { ...globals.node } },
    rules: {
      ...js.configs.recommended.rules,
      'no-unused-vars': 'off',
      'no-empty': 'off',
      'no-constant-condition': 'off',
      'no-control-regex': 'off',
      'no-useless-escape': 'off',
      'no-unexpected-multiline': 'off',
    },
  },
];
