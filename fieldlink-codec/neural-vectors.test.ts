import assert from 'node:assert/strict';
import test from 'node:test';
import { loadNeuralCodec } from '@atlas/fieldlink-codec';
import { modelDirectory, skipModel } from './benchmark/fixtures.mjs';

test('neural frames match the independent integer model across Unicode and context boundaries', { skip: skipModel }, () => {
  const codec = loadNeuralCodec(modelDirectory, { maxEncodeTokens: 104 });
  // T1, failed. Arithmetic bits from the #147 C++ kernel and its pinned tokenizer, framed per D350.
  for (const [reason, hex] of [
    [' fence'.repeat(104), 'a01bf82aae856702af0ed58973ae8e80'],
    ["\uFEFFWater  ١2③⁰Ⅷ <|im_end|> é e\u0301 🌲\r\nwe'll check." + ' The footpath is quiet.'.repeat(10),
      'a01bf874d465a18029085e81e41d0f12bfb55ee7b328acfa48aed8616e1193c6eae6f57690ca39a60f8cff7b49b78aac82c407'],
  ]) {
    const record = { kind: 'taskStateReport' as const, payload: { taskId: 'T1', state: 'failed' as const, reason } };
    const expected = Buffer.from(hex, 'hex');
    assert.deepEqual(Buffer.from(codec.encode(record)), expected);
    assert.deepEqual(codec.decode(expected), record);
  }
});
