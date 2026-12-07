import assert from 'node:assert/strict';
import test from 'node:test';
import { ESLint, RuleTester } from 'eslint';
import functionLength from './eslint-function-length.mjs';

const body = lines => 'function f() {\n' + '  x();\n'.repeat(lines - 2) + '}\n';
const filename = 'example.ts';
const allow = { 'example.ts': { f: 90 } };
const limitRule = functionLength.rules['max-function-lines'];
const shrinkRule = functionLength.rules['max-function-lines-shrink'];

test('errors when a function is over the cap or an allowlisted function grows', () => {
  new RuleTester().run('max-function-lines', limitRule, {
    valid: [
      { code: body(80), filename },
      { code: body(90), filename, options: [allow] },
      { code: body(85), filename, options: [allow] },
      { code: body(70), filename, options: [allow] }
    ],
    invalid: [
      { code: body(81), filename, errors: [{ message: /^f is 81 lines; the limit is 80\. Split it/ }] },
      { code: body(91), filename, options: [allow], errors: [{ message: /^f grew to 91 lines; .* holds it at 90/ }] },
      { code: 'const g = () => 1;', filename, options: [allow],
        errors: [{ message: /lists f in this file, but no function has that name/ }] }
    ]
  });
});

test('warns when an allowlisted function shrinks, naming how to update the allowlist', () => {
  new RuleTester().run('max-function-lines-shrink', shrinkRule, {
    valid: [
      { code: body(90), filename, options: [allow] },
      { code: body(91), filename, options: [allow] },
      { code: 'const g = () => 1;', filename, options: [allow] }
    ],
    invalid: [
      { code: body(85), filename, options: [allow],
        errors: [{ message: /^f shrank to 85 lines\. Lower its entry in scripts\/function-length-allowlist\.json to 85\./ }] },
      { code: body(70), filename, options: [allow],
        errors: [{ message: /^f shrank to 70 lines\. Remove its entry from scripts\/function-length-allowlist\.json/ }] }
    ]
  });
});

test('growth is an error and shrink is a warning, so eslint exits 0 on shrink alone', async () => {
  const eslint = new ESLint({
    overrideConfigFile: true,
    overrideConfig: [{
      files: ['**/*.ts'],
      plugins: { atlas: functionLength },
      rules: {
        'atlas/max-function-lines': ['error', allow],
        'atlas/max-function-lines-shrink': ['warn', allow]
      }
    }]
  });
  const lint = code => eslint.lintText(code, { filePath: filename });

  const grown = (await lint(body(91)))[0];
  assert.equal(grown.errorCount, 1);
  assert.equal(grown.warningCount, 0);
  assert.equal(grown.messages[0].severity, 2);
  assert.match(grown.messages[0].message, /grew to 91 lines/);

  const shrunk = (await lint(body(85)))[0];
  assert.equal(shrunk.errorCount, 0);
  assert.equal(shrunk.warningCount, 1);
  assert.equal(shrunk.messages[0].severity, 1);
  assert.match(shrunk.messages[0].message, /shrank to 85 lines\. Lower its entry/);
  assert.equal(ESLint.getErrorResults([shrunk]).length, 0);
});
