import tseslint from 'typescript-eslint';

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
    '@typescript-eslint/no-unsafe-return': 'error'
  }
});
