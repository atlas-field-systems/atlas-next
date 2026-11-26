import assert from 'node:assert/strict';
import test from 'node:test';
import { validate } from '../../index.ts';

test('geo feature events require enough geographic positions for their shape', () => {
  const position = { latitude: 51, longitude: -1 };
  for (const [kind, count] of [['point', 1], ['line', 2], ['area', 3]] as const) {
    const vertices = Array(count).fill(position);
    const record = { type: 'geoFeature', featureId: 'f', geometry: { kind, vertices } };
    assert.deepEqual(validate('geoFeature', record), []);
    assert.ok(validate('geoFeature', { ...record, geometry: { kind, vertices: vertices.slice(1) } }).length);
  }
});
