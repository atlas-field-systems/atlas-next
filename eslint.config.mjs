import tseslint from 'typescript-eslint';
import { readFileSync } from 'node:fs';
import functionLength from './scripts/eslint-function-length.mjs';

const functionLengthAllowlist = JSON.parse(readFileSync(new URL('./scripts/function-length-allowlist.json', import.meta.url), 'utf8'));

// Typed rules for what `tsc --noEmit` lets through: values typed `any`, explicit or inferred
// (such as from `JSON.parse` or `Array.isArray`). Parse unknown data by narrowing instead.
export default tseslint.config({ ignores: ['simulations/.venv/**', 'fieldlink-codec/dist/**', 'gateway/dist/**', 'interface/dist/**'] }, {
  files: ['**/*.ts', '**/*.tsx'],
  ignores: ['node_modules/**'],
  extends: [tseslint.configs.base],
  languageOptions: { parserOptions: { projectService: true } },
  rules: {
    '@typescript-eslint/no-explicit-any': 'error',
    '@typescript-eslint/no-unsafe-argument': 'error',
    '@typescript-eslint/no-unsafe-assignment': 'error',
    '@typescript-eslint/no-unsafe-call': 'error',
    '@typescript-eslint/no-unsafe-member-access': 'error',
    '@typescript-eslint/no-unsafe-return': 'error',
    'no-restricted-syntax': ['error',
      { selector: 'BinaryExpression[operator="/"][right.value=180]:has(MemberExpression[object.name="Math"][property.name="PI"])',
        message: 'Use DEG_TO_RAD from shared/geodesy.ts instead of Math.PI / 180.' },
      { selector: 'BinaryExpression[operator="/"][left.value=180]:has(MemberExpression[object.name="Math"][property.name="PI"])',
        message: 'Use RAD_TO_DEG from shared/geodesy.ts instead of 180 / Math.PI.' }
    ],
    'no-restricted-imports': ['error', ...['node:fs', 'fs'].map(name => ({
      name, importNames: ['renameSync'],
      message: 'Use writeFileAtomic, publishFile or renameDurable from shared/atomic-file.ts. A bare renameSync can lose the file after a crash.'
    }))],
    'no-restricted-properties': ['error', {
      property: 'renameSync',
      message: 'Use writeFileAtomic, publishFile or renameDurable from shared/atomic-file.ts. A bare renameSync can lose the file after a crash.'
    }]
  }
}, {
  files: ['**/*.ts', '**/*.tsx'],
  ignores: ['node_modules/**', '**/*.test.ts', '**/*.spec.ts', '**/testing/**'],
  plugins: { atlas: functionLength },
  rules: {
    'atlas/max-function-lines': ['error', functionLengthAllowlist],
    'atlas/max-function-lines-shrink': ['warn', functionLengthAllowlist]
  }
}, {
  files: ['shared/geodesy.ts'],
  rules: { 'no-restricted-syntax': 'off' }
}, {
  files: ['shared/atomic-file.ts'],
  rules: { 'no-restricted-imports': 'off', 'no-restricted-properties': 'off' }
});
