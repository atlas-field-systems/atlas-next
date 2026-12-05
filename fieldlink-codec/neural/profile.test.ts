import assert from 'node:assert/strict';
import test from 'node:test';
import { loadNeuralProfile } from './profile.ts';
import { modelDirectory, skipModel } from './model-test-path.ts';

test('the fixed profile reproduces independent arithmetic bits and rejects a redundant ending', { skip: skipModel }, () => {
  const profile = loadNeuralProfile(modelDirectory, 104);
  const text = 'battery below return threshold';
  const code = profile.tryEncode(text)!;
  assert.ok(code);
  assert.deepEqual(code, { tokenCount: 5, bits: '00110100000001101010101010000100110000110101010001001011111000100' });
  const compact = { ...code, bits: code.bits.slice(0, -2) };
  assert.equal(profile.decodeCompact(compact), text);
  assert.throws(() => profile.decodeCompact(code), /[Nn]oncanonical/);
  assert.throws(() => profile.decodeCompact({ tokenCount: 100_000_000, bits: '1' }), /token count/);
  // Independent kernel output across the 128-position context boundary.
  assert.deepEqual(profile.tryEncode(' fence'.repeat(104)), { tokenCount: 104,
    bits: '1010111010000101011001110000001010101111000011101101010110001001011100111010111010001110111111' });
});
