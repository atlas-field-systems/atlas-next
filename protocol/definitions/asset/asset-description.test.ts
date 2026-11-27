import assert from 'node:assert/strict';
import test from 'node:test';
import { validate } from '../../index.ts';

test('Asset descriptions require a type from the fixed list', () => {
  const description = { reports: ['battery'], commands: ['takeoff'], settings: ['pause'] };
  for (const type of ['quadcopter', 'fixed-wing', 'rover', 'sensor']) {
    assert.deepEqual(validate('assetDescription', { ...description, type }), []);
  }
  assert.match(validate('assetDescription', description).join(' '), /required property 'type'/);
  for (const type of ['submarine', null]) {
    assert.match(validate('assetDescription', { ...description, type }).join(' '), /^\/type /);
  }
});
