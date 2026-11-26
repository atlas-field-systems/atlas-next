import assert from 'node:assert/strict';
import test from 'node:test';
import { validate } from './index.ts';

test('validates an Asset description and explains missing fields', () => {
  assert.deepEqual(validate('assetDescription', { reports: [], commands: [], settings: [] }), []);
  assert.match(validate('assetDescription', { reports: [], commands: [] }).join(' '), /settings/);
});
