import { RangeDecoder, RangeEncoder } from '../range.ts';
import { loadPredictor } from './predictor.ts';
import { loadTokenizer } from './tokenizer.ts';
import { vocab } from './weights.ts';

const prompt = 'Notes from the site inspection:\nDrain cover loose near the footpath.\nShade cloth torn at the nursery entrance.\n';
export type NeuralCode = { tokenCount: number; bits: string };
export type NeuralProfile = {
  tryEncode(text: string): NeuralCode | undefined;
  decodeCompact(code: NeuralCode): string;
};

// A complete arithmetic code ends in a bit followed by at least one opposite bit.
// The research bounded ending drops that final run only when 16 fill bits restore it.
export function compactEnding(bits: string) {
  let cut = bits.length;
  while (cut > 0 && bits[cut - 1] === bits.at(-1) && bits.length - cut <= 16) cut--;
  return bits.length - cut <= 16 ? bits.slice(0, cut) : bits;
}

export function gamma(value: number) {
  const payload = (value + 1).toString(2);
  return '0'.repeat(payload.length - 1) + payload;
}

function smallerThanEscape(text: string, code: NeuralCode) {
  const length = Buffer.byteLength(text);
  return gamma(code.tokenCount).length + code.bits.length <= gamma(length).length + length * 8;
}

function symbolAt(cdf: Int32Array, point: number) {
  let low = 0, high = cdf.length - 1;
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (point < cdf[mid]) high = mid;
    else low = mid;
  }
  return low;
}

export function loadNeuralProfile(directory: string, maxEncodeTokens: number): NeuralProfile {
  const tokens = loadTokenizer(directory);
  const predictor = loadPredictor(directory, [0, ...tokens.encode(prompt)!]);
  return {
    tryEncode(text) {
      const ids = tokens.encode(text);
      if (!ids || ids.length > maxEncodeTokens) return undefined;
      const state = predictor.startRecord(), coder = new RangeEncoder();
      for (let i = 0; i < ids.length; i++) {
        const cdf = state.cdf, token = ids[i];
        coder.narrow(cdf[token], cdf[token + 1], cdf[vocab]);
        if (i + 1 < ids.length) state.advance(token);
      }
      const code = { tokenCount: ids.length, bits: ids.length ? coder.finishBits() : '' };
      return smallerThanEscape(text, code) ? code : undefined;
    },
    decodeCompact({ tokenCount, bits }) {
      // Each other token has mass >= 1 and total mass is below 2^24. Bound expansion
      // by the transmitted arithmetic field before doing inference on an untrusted count.
      if (!Number.isSafeInteger(tokenCount) || tokenCount < 0 || (tokenCount > 0 && !bits.length) ||
          tokenCount > (bits.length + 16 + 32) * (Math.floor(2 ** 24 / (vocab - 1)) + 1)) {
        throw new Error('Invalid neural token count');
      }
      const extended = bits + (bits.endsWith('1') ? '0' : '1').repeat(16);
      const bytes = new Uint8Array(Math.ceil(extended.length / 8));
      for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(extended.slice(8 * i, 8 * i + 8).padEnd(8, '0'), 2);
      const decoder = new RangeDecoder(bytes), mirror = new RangeEncoder(), state = predictor.startRecord();
      const ids: number[] = [];
      for (let i = 0; i < tokenCount; i++) {
        const cdf = state.cdf, total = cdf[vocab], token = symbolAt(cdf, decoder.point(total));
        decoder.narrow(cdf[token], cdf[token + 1], total);
        mirror.narrow(cdf[token], cdf[token + 1], total);
        ids.push(token);
        if (i + 1 < tokenCount) state.advance(token);
      }
      const text = tokens.decode(ids);
      const canonical = tokens.encode(text)!;
      const full = tokenCount ? mirror.finishBits() : '';
      if (compactEnding(full) !== bits || canonical.length !== tokenCount ||
          canonical.some((id, i) => id !== ids[i]) || !smallerThanEscape(text, { tokenCount, bits: full })) {
        throw new Error('Noncanonical neural text');
      }
      return text;
    },
  };
}
