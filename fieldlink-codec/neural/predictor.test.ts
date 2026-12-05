import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { loadPredictor } from './predictor.ts';
import { modelDirectory, skipModel } from '../benchmark/fixtures.mjs';

test('SmolLM2-360M predicts the reference integer probabilities after the inspection prompt', { skip: skipModel }, () => {
  // Token IDs from the pinned tokenizer. verify.py hashes the complete CDF at every step.
  const prompt = [0, 26622, 429, 260, 2530, 14789, 42, 198, 52, 1155, 3114, 10918, 2141, 260,
    3374, 1537, 30, 198, 4370, 903, 11244, 12204, 418, 260, 20557, 11759, 30, 198];
  const state = loadPredictor(modelDirectory, prompt).startRecord();
  const digest = createHash('sha256');
  function append() {
    const bytes = Buffer.alloc(state.cdf.length * 4);
    state.cdf.forEach((value, i) => bytes.writeInt32LE(value, 4 * i));
    digest.update(bytes);
  }
  append();
  for (const id of [504, 3374, 1537, 314, 8354, 30]) { // The footpath is quiet.
    state.advance(id);
    append();
  }
  assert.equal(digest.digest('hex'), 'f4a2f3c319936df429ab33075c08868c3b4887ba6ed8de007d8cbd66ebfdff36');
});
