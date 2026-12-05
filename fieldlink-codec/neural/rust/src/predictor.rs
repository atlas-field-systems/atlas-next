use crate::weights::{
    HEAD_WIDTH, HEADS, KV_HEADS, KV_WIDTH, LAYERS, Layer, Matrix, VOCAB, WIDTH, WINDOW, Weights,
    Words,
};

const Q: i64 = 16384;
const SCALE: i64 = 1 << 24;
const CAP: i64 = (1 << 26) - 1;

fn clip(value: i64) -> i32 {
    value.clamp(-CAP, CAP) as i32
}

fn normalize(x: &[i32], weights: Words<'_>) -> Vec<i32> {
    let square = x.iter().map(|&v| i64::from(v).pow(2)).sum::<i64>() / WIDTH as i64 + 2684;
    let root = square.isqrt();
    x.iter()
        .enumerate()
        .map(|(i, &v)| clip(i64::from(v) * i64::from(weights.get(i)) / root))
        .collect()
}

#[cfg(not(target_arch = "wasm32"))]
fn dot_i8(a: &[i16], b: &[u8]) -> i32 {
    a.iter()
        .zip(b)
        .map(|(&x, &y)| i32::from(x) * i32::from(y as i8))
        .sum()
}

#[cfg(target_arch = "wasm32")]
fn dot_i8(a: &[i16], b: &[u8]) -> i32 {
    use core::arch::wasm32::*;

    let mut sum = i32x4_splat(0);
    for (a, b) in a.as_chunks::<8>().0.iter().zip(b.as_chunks::<8>().0) {
        // The input is widened once per projection. Both loads permit unaligned addresses.
        let (a, b) = unsafe {
            (
                v128_load(a.as_ptr().cast()),
                i16x8_load_extend_i8x8(b.as_ptr().cast()),
            )
        };
        sum = i32x4_add(sum, i32x4_dot_i16x8(a, b));
    }
    i32x4_extract_lane::<0>(sum)
        + i32x4_extract_lane::<1>(sum)
        + i32x4_extract_lane::<2>(sum)
        + i32x4_extract_lane::<3>(sum)
}

fn project(matrix: &Matrix<'_>, x: &[i32]) -> Vec<i32> {
    let peak = x.iter().map(|v| v.abs()).max().unwrap();
    let step = ((peak + 126) / 127).max(1);
    let half = step / 2;
    let quantized: Vec<i16> = x
        .iter()
        .map(|&v| ((v + if v >= 0 { half } else { -half }) / step) as i16)
        .collect();
    // Both frozen widths are multiples of eight. Even the widest dot product fits i32.
    matrix
        .rows
        .chunks_exact(matrix.columns)
        .enumerate()
        .map(|(i, row)| {
            let sum = i64::from(dot_i8(&quantized, row));
            let scaled = (sum * i64::from(matrix.scales.get(i))).saturating_mul(i64::from(step));
            clip(scaled / SCALE)
        })
        .collect()
}

fn rotate(x: &mut [i32], pos: usize, weights: &Weights<'_>) {
    let half = HEAD_WIDTH / 2;
    for head in x.as_chunks_mut::<HEAD_WIDTH>().0 {
        let (first, second) = head.split_at_mut(half);
        for (j, (a, b)) in first.iter_mut().zip(second).enumerate() {
            let (u, v) = (i64::from(*a), i64::from(*b));
            let c = i64::from(weights.cosine.get(pos * half + j));
            let s = i64::from(weights.sine.get(pos * half + j));
            *a = clip((u * c - v * s) / Q);
            *b = clip((u * s + v * c) / Q);
        }
    }
}

fn exponential(table: Words<'_>, delta: i32) -> i32 {
    table.get(((delta + 32) as usize / 64).min(5120))
}

struct LayerCache {
    keys: Vec<[i32; KV_WIDTH]>,
    values: Vec<[i32; KV_WIDTH]>,
}

pub struct Cache(Vec<LayerCache>);

impl Cache {
    pub fn new() -> Self {
        Self(
            (0..LAYERS)
                .map(|_| LayerCache {
                    keys: vec![[0; KV_WIDTH]; WINDOW],
                    values: vec![[0; KV_WIDTH]; WINDOW],
                })
                .collect(),
        )
    }
}

fn attention(
    x: &[i32],
    pos: usize,
    layer: &Layer<'_>,
    weights: &Weights<'_>,
    cache: &mut LayerCache,
) -> Vec<i32> {
    let mut query = project(&layer.query, x);
    let mut key = project(&layer.key, x);
    rotate(&mut query, pos, weights);
    rotate(&mut key, pos, weights);
    cache.keys[pos].copy_from_slice(&key);
    cache.values[pos].copy_from_slice(&project(&layer.value, x));

    let mut out = [0; WIDTH];
    let mut scores = [0; WINDOW];
    let scores = &mut scores[..=pos];
    for (h, query_head) in query.as_chunks::<HEAD_WIDTH>().0.iter().enumerate() {
        let offset = h / (HEADS / KV_HEADS) * HEAD_WIDTH;
        for (score, key) in scores.iter_mut().zip(&cache.keys) {
            let sum: i64 = query_head
                .iter()
                .zip(&key[offset..offset + HEAD_WIDTH])
                .map(|(&a, &b)| i64::from(a) * i64::from(b))
                .sum();
            *score = clip((sum / Q) * 2048 / Q);
        }
        let best = *scores.iter().max().unwrap();
        for score in scores.iter_mut() {
            *score = exponential(weights.exp, best - *score);
        }
        let total: i64 = scores.iter().map(|&value| i64::from(value)).sum();
        for (j, output) in out[h * HEAD_WIDTH..][..HEAD_WIDTH].iter_mut().enumerate() {
            let sum: i64 = scores
                .iter()
                .zip(&cache.values)
                .map(|(&score, values)| i64::from(score) * i64::from(values[offset + j]))
                .sum();
            *output = (sum / total) as i32;
        }
    }
    project(&layer.output, &out)
}

fn add_residual(x: &mut [i32], delta: Vec<i32>) {
    for (value, delta) in x.iter_mut().zip(delta) {
        *value = clip(i64::from(*value) + i64::from(delta));
    }
}

pub fn forward(weights: &Weights<'_>, cache: &mut Cache, token: usize, pos: usize) -> Vec<i32> {
    let embedding = &weights.embedding;
    let scale = i64::from(embedding.scales.get(token));
    let mut x: Vec<i32> = embedding
        .row(token)
        .iter()
        .map(|&weight| (i64::from(weight as i8) * scale * Q / SCALE) as i32)
        .collect();
    for (layer, cache) in weights.layers().zip(&mut cache.0) {
        let norm = normalize(&x, layer.norm);
        add_residual(&mut x, attention(&norm, pos, &layer, weights, cache));
        let norm = normalize(&x, layer.ff_norm);
        let mut gate = project(&layer.gate, &norm);
        let up = project(&layer.up, &norm);
        for (g, up) in gate.iter_mut().zip(up) {
            let ex = i64::from(exponential(weights.exp, g.abs()));
            let g64 = i64::from(*g);
            let silu = g64 * if g64 >= 0 { SCALE } else { ex } / (SCALE + ex);
            *g = clip(silu * i64::from(up) / Q);
        }
        add_residual(&mut x, project(&layer.down, &gate));
    }
    x
}

pub fn distribution(weights: &Weights<'_>, x: &[i32], cdf: &mut [i32; VOCAB + 1]) {
    let logits = project(&weights.embedding, &normalize(x, weights.final_norm));
    let best = *logits.iter().max().unwrap();
    let mut total = 0;
    for (&logit, mass) in logits.iter().zip(&mut cdf[1..]) {
        *mass = exponential(weights.exp, best - logit);
        total += i64::from(*mass);
    }
    let mut shift = 0;
    while total >= 1 << 23 {
        total >>= 1;
        shift += 1;
    }
    let mut cumulative = 0;
    for mass in &mut cdf[1..] {
        cumulative += (*mass >> shift) + 1;
        *mass = cumulative;
    }
}

#[cfg(test)]
mod tests {
    use super::dot_i8;

    #[test]
    fn matrix_products_accumulate_signed_weights_across_simd_chunks() {
        let input = [-127, 127, -11, 19, 0, 1, 9, 4, -1, 12, 9, 2, 7, 9, 21, -42];
        let weights = [127, -127, -1, 1, 0, 100, -56, 4, -1, -12, 0, 2, 0, 0, 0, 42];
        assert_eq!(dot_i8(&input, &weights.map(|weight| weight as u8)), -34_519);
    }
}
