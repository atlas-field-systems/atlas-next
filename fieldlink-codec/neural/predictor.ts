import { headWidth, heads, kvHeads, kvWidth, readWeights, width, windowSize, type Matrix, type Weights } from './weights.ts';

const q = 16384, scale = 2 ** 24, cap = 2 ** 26 - 1;
const clip = (value: number) => Math.trunc(Math.max(-cap, Math.min(cap, value)));

// All products below fit exactly before addition. On large activations the sum can need
// 64 bits. Preserve integer division toward zero even when signed terms later cancel.
function dotQuotient(a: Int32Array, b: Int32Array, i: number, j: number, count: number, stride: number, divisor: number) {
  let sum = 0;
  for (let n = 0; n < count; n++) {
    const next = sum + a[i + n] * b[j + n * stride];
    if (!Number.isSafeInteger(next)) {
      let wide = BigInt(sum);
      for (; n < count; n++) wide += BigInt(a[i + n]) * BigInt(b[j + n * stride]);
      return Number(wide / BigInt(divisor));
    }
    sum = next;
  }
  return Math.trunc(sum / divisor);
}

function normalize(x: Int32Array, weights: Int32Array) {
  const square = dotQuotient(x, x, 0, 0, width, 1, width) + 2684;
  // Integer square root by Newton iteration from an upper bound.
  let root = cap + 1;
  for (;;) {
    const next = Math.floor((root + Math.floor(square / root)) / 2);
    if (next >= root) break;
    root = next;
  }
  return x.map((value, j) => clip(value * weights[j] / root));
}

function project(matrix: Matrix, x: Int32Array) {
  const { columns, scales, data } = matrix;
  let peak = 0;
  for (const value of x) peak = Math.max(peak, Math.abs(value));
  const step = Math.max(1, Math.ceil(peak / 127)), half = Math.floor(step / 2);
  const a = Int8Array.from(x, value => (value + (value >= 0 ? half : -half)) / step);
  const result = new Int32Array(scales.length);
  for (let row = 0; row < result.length; row++) {
    let sum = 0;
    const start = row * columns;
    // Both frozen matrix widths are multiples of four.
    for (let j = 0; j < columns; j += 4) {
      const i = start + j;
      sum += a[j] * data[i] + a[j + 1] * data[i + 1] + a[j + 2] * data[i + 2] + a[j + 3] * data[i + 3];
    }
    // Products outside the exact JS integer range already exceed the saturation bound.
    result[row] = clip(sum * scales[row] * step / scale);
  }
  return result;
}

function rotate(x: Int32Array, pos: number, weights: Weights) {
  const half = headWidth / 2;
  for (let base = 0; base < x.length; base += headWidth) {
    for (let j = 0; j < half; j++) {
      const a = x[base + j], b = x[base + j + half];
      const c = weights.cosine[pos * half + j], s = weights.sine[pos * half + j];
      x[base + j] = clip((a * c - b * s) / q);
      x[base + j + half] = clip((a * s + b * c) / q);
    }
  }
}

function exponential(table: Int32Array, delta: number) {
  return table[Math.min(5120, Math.floor((delta + 32) / 64))];
}

function attention(x: Int32Array, pos: number, layer: Weights['layers'][number], weights: Weights) {
  const query = project(layer.query, x), key = project(layer.key, x);
  rotate(query, pos, weights);
  rotate(key, pos, weights);
  layer.keys.set(key, pos * kvWidth);
  layer.values.set(project(layer.value, x), pos * kvWidth);
  const out = new Int32Array(width), scores = new Int32Array(pos + 1);
  for (let h = 0; h < heads; h++) {
    const offset = Math.floor(h / (heads / kvHeads)) * headWidth;
    for (let t = 0; t <= pos; t++) {
      const score = dotQuotient(query, layer.keys, h * headWidth, t * kvWidth + offset, headWidth, 1, q);
      scores[t] = clip(score * 2048 / q);
    }
    const best = Math.max(...scores);
    let total = 0;
    for (let t = 0; t <= pos; t++) {
      scores[t] = exponential(weights.exp, best - scores[t]);
      total += scores[t];
    }
    for (let j = 0; j < headWidth; j++) {
      out[h * headWidth + j] = dotQuotient(scores, layer.values, 0, offset + j, pos + 1, kvWidth, total);
    }
  }
  return project(layer.output, out);
}

function addResidual(x: Int32Array, delta: Int32Array) {
  for (let j = 0; j < x.length; j++) x[j] = clip(x[j] + delta[j]);
}

function forward(weights: Weights, token: number, pos: number) {
  const embedding = weights.embedding;
  const x = Int32Array.from(embedding.data.subarray(token * width, (token + 1) * width),
    weight => weight * embedding.scales[token] * q / scale);
  for (const layer of weights.layers) {
    addResidual(x, attention(normalize(x, layer.norm), pos, layer, weights));
    const norm = normalize(x, layer.ffNorm);
    const gate = project(layer.gate, norm), up = project(layer.up, norm);
    for (let j = 0; j < gate.length; j++) {
      const g = gate[j], ex = exponential(weights.exp, Math.abs(g));
      const silu = Math.trunc(g * (g >= 0 ? scale : ex) / (scale + ex));
      gate[j] = clip(silu * up[j] / q);
    }
    addResidual(x, project(layer.down, gate));
  }
  return x;
}

function distribution(logits: Int32Array, exp: Int32Array) {
  let best = logits[0];
  for (const value of logits) best = Math.max(best, value);
  const cdf = new Int32Array(logits.length + 1);
  let total = 0;
  for (let i = 0; i < logits.length; i++) {
    cdf[i + 1] = exponential(exp, best - logits[i]);
    total += cdf[i + 1];
  }
  let shift = 0;
  while (total >= 2 ** 23) { total /= 2; shift++; }
  for (let i = 1; i < cdf.length; i++) cdf[i] = cdf[i - 1] + (cdf[i] >> shift) + 1;
  return cdf;
}

export function loadPredictor(directory: string, prompt: readonly number[]) {
  const weights = readWeights(directory);
  function predict(token: number, pos: number) {
    const x = forward(weights, token, pos);
    return distribution(project(weights.embedding, normalize(x, weights.finalNorm)), weights.exp);
  }
  for (let pos = 0; pos < prompt.length - 1; pos++) forward(weights, prompt[pos], pos);
  const promptCdf = predict(prompt[prompt.length - 1], prompt.length - 1);
  // Only the synchronous current note uses the suffix. Earlier positions of the cache
  // contain the immutable prompt. Resetting the cursor hides all previous suffix rows.
  return {
    startRecord() {
      let pos = prompt.length, cdf = promptCdf;
      return {
        get cdf() { return cdf; },
        advance(token: number) {
          if (pos === windowSize - 1) { pos = prompt.length; cdf = promptCdf; }
          else cdf = predict(token, pos++);
        },
      };
    },
  };
}
