import test from 'node:test';
import { RuleTester } from 'eslint';
import functionLength from './eslint-function-length.mjs';

const body = lines => 'function f() {\n' + '  x();\n'.repeat(lines - 2) + '}\n';
const filename = 'example.ts';
const rule = functionLength.rules['max-function-lines'];

test('caps new functions and ratchets allowlisted ones down', () => {
  new RuleTester().run('max-function-lines', rule, {
    valid: [
      { code: body(80), filename },
      { code: body(90), filename, options: [{ 'example.ts': { f: 90 } }] }
    ],
    invalid: [
      { code: body(81), filename, errors: [{ message: /^f is 81 lines; the limit is 80\. Split it/ }] },
      { code: body(91), filename, options: [{ 'example.ts': { f: 90 } }], errors: [{ message: /^f grew to 91 lines; .* holds it at 90/ }] },
      { code: body(85), filename, options: [{ 'example.ts': { f: 90 } }], errors: [{ message: /^f shrank to 85 lines\. Lower its entry .* to 85\./ }] },
      { code: body(70), filename, options: [{ 'example.ts': { f: 90 } }], errors: [{ message: /^f shrank to 70 lines\. Remove its entry/ }] },
      { code: 'const g = () => 1;', filename, options: [{ 'example.ts': { f: 90 } }], errors: [{ message: /lists f in this file, but no function has that name/ }] }
    ]
  });
});
