import assert from 'node:assert/strict';
import test from 'node:test';
import { duplicateProblems, functionShapes } from './check-duplicate-helpers.mjs';

const guard = name => `function ${name}(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}`;

test('flags the same body under different names in different files', () => {
  const problems = duplicateProblems([...functionShapes('a.ts', guard('isRecord')), ...functionShapes('b.ts', guard('record'))]);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /a\.ts:1 isRecord, b\.ts:1 record\. Export one copy from a shared module/);
});

test('ignores copies inside one file and different bodies', () => {
  const same = [...functionShapes('a.ts', guard('first') + '\n' + guard('second'))];
  assert.deepEqual(duplicateProblems(same), []);
  const other = guard('record').replace('!Array.isArray(value)', 'true');
  assert.deepEqual(duplicateProblems([...functionShapes('a.ts', guard('isRecord')), ...functionShapes('b.ts', other)]), []);
});

test('reads arrow functions assigned to constants', () => {
  const arrow = `const record = (value: unknown) => typeof value === 'object' && value !== null && !Array.isArray(value);`;
  assert.equal(functionShapes('c.ts', arrow).length, 1);
});
