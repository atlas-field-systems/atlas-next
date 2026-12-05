import { readFileSync } from 'node:fs';
import { endianness } from 'node:os';
import { readVerifiedWeights } from './weights.ts';

type InferenceExports = {
  memory: WebAssembly.Memory;
  weights_ptr(): number;
  weights_len(): number;
  window_size(): number;
  cdf_len(): number;
  forward(token: number, position: number, needsCdf: 0 | 1): number;
};

function isInference(exports: WebAssembly.Exports): exports is InferenceExports {
  return exports.memory instanceof WebAssembly.Memory &&
    typeof exports.weights_ptr === 'function' && typeof exports.weights_len === 'function' &&
    typeof exports.window_size === 'function' && typeof exports.cdf_len === 'function' &&
    typeof exports.forward === 'function';
}

let module: WebAssembly.Module | undefined;
const littleEndian = endianness() === 'LE';

export function loadPredictor(directory: string, prompt: readonly number[]) {
  module ??= new WebAssembly.Module(readFileSync(new URL('./inference.wasm', import.meta.url)));
  const wasm = new WebAssembly.Instance(module).exports;
  if (!isInference(wasm)) throw new Error('Invalid Fieldlink inference module');

  const weightsPtr = wasm.weights_ptr();
  readVerifiedWeights(directory, new Uint8Array(wasm.memory.buffer, weightsPtr, wasm.weights_len()));

  const cdfLength = wasm.cdf_len();
  const predict = (token: number, position: number) => {
    const pointer = wasm.forward(token, position, 1);
    // WebAssembly stores words little-endian and may grow memory during forward.
    if (littleEndian) return new Int32Array(wasm.memory.buffer, pointer, cdfLength);
    const view = new DataView(wasm.memory.buffer, pointer, cdfLength * 4);
    return Int32Array.from({ length: cdfLength }, (_, i) => view.getInt32(i * 4, true));
  };

  for (let pos = 0; pos < prompt.length - 1; pos++) wasm.forward(prompt[pos], pos, 0);
  const promptCdf = predict(prompt[prompt.length - 1], prompt.length - 1).slice();
  const resetAt = wasm.window_size() - 1;
  // The synchronous current note uses the suffix. Resetting the cursor hides all previous suffix rows.
  return {
    startRecord() {
      let pos = prompt.length, cdf = promptCdf;
      return {
        get cdf() { return cdf; },
        advance(token: number) {
          if (pos === resetAt) { pos = prompt.length; cdf = promptCdf; }
          else cdf = predict(token, pos++);
        },
      };
    },
  };
}
