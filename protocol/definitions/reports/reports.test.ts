import assert from 'node:assert/strict';
import test from 'node:test';
import { validate } from '../../index.ts';

test('each report definition accepts its payload and rejects invalid values', () => {
  for (const [kind, valid, invalid] of [
    ['position', { latitude: 1, longitude: 2, altitude: 3, heading: 4 }, { latitude: 91, longitude: 2, altitude: 3, heading: 4 }],
    ['battery', { percent: 75 }, { percent: -5 }],
    ['setting', { name: 'pause', value: false }, { name: '', value: true }],
  ] as const) {
    assert.deepEqual(validate(kind, valid), []);
    assert.ok(validate(kind, invalid).length);
  }
});

test('pause is a boolean Asset setting', () => {
  assert.ok(validate('setting', { name: 'pause', value: 'false' }).length);
});
