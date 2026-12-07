import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { ESLint, RuleTester } from 'eslint';
import functionLength from './eslint-function-length.mjs';

const body = lines => 'function f() {\n' + '  x();\n'.repeat(lines - 2) + '}\n';
const marked = lines => '// max-lines: 90\n' + body(lines);
const callback = lines => '() => {\n' + '  x();\n'.repeat(lines - 2) + '}';
const limitRule = functionLength.rules['max-function-lines'];
const shrinkRule = functionLength.rules['max-function-lines-shrink'];

test('errors when a function exceeds its own limit or a marker is left behind', () => {
  new RuleTester().run('max-function-lines', limitRule, {
    valid: [
      body(80),
      marked(90),
      marked(85),
      marked(70),
      '// max-lines: 90\nexport default ' + body(90),
      '// max-lines: 90\nconst f = ' + callback(90) + ';',
      'class Example {\n  // max-lines: 90\n  constructor' + body(90).slice('function f'.length) + '}'
    ],
    invalid: [
      { code: body(81), errors: [{ message: /^f is 81 lines; the limit is 80\. Split it/ }] },
      { code: marked(91), errors: [{ message: /^f grew to 91 lines; its limit is 90\. Split it/ }] },
      { code: '// max-lines: 90\nconst value = 1;\n', errors: [{ message: /marker must be attached to a function/ }] },
      { code: '// max-lines: 90\n\n' + body(80), errors: [{ message: /marker must be attached to a function/ }] },
      { code: '// max-lines: 80\n' + body(80), errors: [{ message: /whole number greater than 80/ }] },
      { code: '// max-lines: 90\n' + marked(90), errors: [{ message: /marker must be attached to a function/ }] },
      { code: 'class Example {\n  constructor' + body(81).slice('function f'.length) + '}',
        errors: [{ message: /^constructor is 81 lines/ }] },
      { code: 'class Example {\n  toString' + body(81).slice('function f'.length) + '}',
        errors: [{ message: /^toString is 81 lines/ }] },
      { code: 'useEffect(/* max-lines: 90 */ ' + callback(90) + ');\nuseEffect(' + callback(85) + ');',
        errors: [{ message: /^useEffect\(\.\.\.\) is 85 lines/, line: 91 }] }
    ]
  });
});

test('warns when a grandfathered function shrinks and says how to update its marker', () => {
  new RuleTester().run('max-function-lines-shrink', shrinkRule, {
    valid: [marked(90), marked(91), body(85), 'const g = () => 1;'],
    invalid: [
      { code: marked(85), errors: [{ message: /^f shrank to 85 lines\. Lower its marker to 85\./ }] },
      { code: marked(80), errors: [{ message: /^f shrank to 80 lines\. Remove its max-lines marker/ }] }
    ]
  });
});

test('the shipped ESLint config caps JS and TS source and excludes tests and test helpers', async () => {
  const eslint = new ESLint({ cwd: fileURLToPath(new URL('../', import.meta.url)) });
  for (const extension of ['js', 'mjs', 'ts', 'tsx']) {
    const source = await eslint.calculateConfigForFile('interface/src/example.' + extension);
    assert.deepEqual(source.rules['atlas/max-function-lines'], [2]);
    assert.deepEqual(source.rules['atlas/max-function-lines-shrink'], [1]);
    for (const file of ['src/example.test.', 'src/example.spec.', 'testing/example.']) {
      const config = await eslint.calculateConfigForFile('interface/' + file + extension);
      assert.equal(config?.rules?.['atlas/max-function-lines'], undefined);
      assert.equal(config?.rules?.['atlas/max-function-lines-shrink'], undefined);
    }
  }
});

test('the shipped ESLint config fails on growth and only warns on shrink from either directory', () => {
  const bin = fileURLToPath(new URL('./bin/eslint.js', import.meta.resolve('eslint/package.json')));
  for (const [directory, file] of [['../', 'interface/src/example.mjs'], ['../interface/', 'src/example.mjs']]) {
    const cwd = fileURLToPath(new URL(directory, import.meta.url));
    const lint = input => spawnSync(process.execPath, [bin, '--stdin', '--stdin-filename', file, '--format', 'json'],
      { cwd, input, encoding: 'utf8' });

    const grown = lint(marked(91));
    assert.equal(grown.status, 1, grown.stderr || grown.stdout);
    const [growth] = JSON.parse(grown.stdout);
    assert.equal(growth.errorCount, 1);
    assert.equal(growth.warningCount, 0);
    assert.match(growth.messages[0].message, /grew to 91 lines/);

    const shrunk = lint(marked(85));
    assert.equal(shrunk.status, 0, shrunk.stderr || shrunk.stdout);
    const [shrinkage] = JSON.parse(shrunk.stdout);
    assert.equal(shrinkage.errorCount, 0);
    assert.equal(shrinkage.warningCount, 1);
    assert.match(shrinkage.messages[0].message, /shrank to 85 lines\. Lower its marker/);
  }
});
