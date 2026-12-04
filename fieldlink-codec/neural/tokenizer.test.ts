import assert from 'node:assert/strict';
import test from 'node:test';
import { loadTokenizer } from './tokenizer.ts';
import { modelDirectory, skipModel } from './model-test-path.ts';

test('the fixed tokenizer preserves digits, special tokens, contractions and exact UTF-8', { skip: skipModel }, () => {
  const tokens = loadTokenizer(modelDirectory);
  const text = "\uFEFFWater  ١2③⁰Ⅷ <|im_end|> é e\u0301 🌲\r\nwe'll check.";
  const ids = [186, 136, 140, 12615, 256, 164, 111, 34, 173, 235, 112, 32571, 125, 173, 223, 117, 216,
    2, 26411, 297, 151, 219, 15107, 230, 127, 201, 198, 677, 3060, 2545, 30];
  assert.deepEqual(tokens.encode(text), ids);
  assert.equal(tokens.decode(ids), text);
  assert.equal(tokens.encode('escape \u{50000}'), undefined); // Pinned vocab lacks this UTF-8 lead byte.
  assert.equal(tokens.encode('escape \uD800'), undefined);
});
