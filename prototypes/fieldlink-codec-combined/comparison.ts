import assert from 'node:assert/strict';
import { validate } from '../../protocol/index.ts';
import { decode as decodeSol, encode as encodeSol } from '../fieldlink-codec-sol/atlas-codec.ts';
import { decode as decodeBaseline, encode as encodeBaseline } from '../fieldlink-codec/atlas-codec.ts';
import { combinedProfile as solV2 } from '../fieldlink-codec-sol/exact-profiles.ts';
import { encode as encodeAstra, decode as decodeAstra, type Context } from './atlas-codec.ts';
import { decodeCombined, encodeCombined, fitted } from './combined-codec.ts';
import type { Example } from './corpus.ts';
import { astraProfile, combinedProfile, methods } from './layouts.ts';
import { contexts } from './measurement.ts';
import { verifyProfile, type Accuracy } from './verify.ts';
import type { RecordType } from './schema.ts';

export const names = [
  'Atlas exact', 'Atlas exact v2', 'Atlas domain exact', 'Atlas bounded + field extras', ...Object.keys(methods),
];
export type FocusMethod = (typeof names)[number];
export const exactName = 'Atlas combined exact';
export const boundedName = 'Atlas combined bounded';
export const generalExact = 'Atlas combined exact (general rules)';
export const generalBounded = 'Atlas combined bounded (general rules)';

export const sol = {
  encode(type: RecordType, record: unknown, ctx?: Context) {
    return encodeSol(type, record, {mode: 'exact-v2', profile: solV2}, ctx).bytes;
  },
  decode: decodeSol,
};

export type Measurement = { median: number; fit: number; count: number; bytes: number };
export function summarize(bytes: number[]): Measurement {
  const sorted = bytes.toSorted((a, b) => a - b);
  return { median: sorted[Math.floor(sorted.length / 2)], fit: bytes.filter(b => b <= 51).length,
    count: bytes.length, bytes: bytes.reduce((a, b) => a + b, 0) };
}

type Pair = [Measurement, Measurement];
export type FocusResult = {
  summaries: Record<string, Record<string, Pair>>;
  rounds: number;
  accuracy: Record<string, Accuracy>;
};

export function focus(examples: Example[]): FocusResult {
  const sizes = new Map<string, [number[], number[]]>();
  const accuracy: Record<string, Accuracy> = {};
  let rounds = 0;
  for (const e of examples) {
    assert.deepEqual(validate(e.type, e.record), [], e.name);
    const share = contexts(e);
    for (const name of names) {
      const outcomes = share.map((context) => {
        const version = Object.entries(methods).find(([method]) => method === name)?.[1];
        const fidelity = name === 'Atlas bounded + field extras' || version?.fidelity === 'bounded' ? 'bounded' : 'exact';
        const profile = version ? combinedProfile(e.type, version, fitted) : astraProfile(e.type, fidelity);
        let bytes: Uint8Array, result: {type: RecordType; record: unknown};
        if (version) {
          bytes = encodeCombined(e.type, e.record, version, context).bytes;
          result = decodeCombined(bytes, context?.ids);
        } else if (name === 'Atlas exact v2') {
          bytes = sol.encode(e.type, e.record, context);
          result = sol.decode(bytes, context?.ids);
        } else if (name === 'Atlas exact') {
          bytes = encodeBaseline(e.type, e.record, {mode: 'exact'}, context).bytes;
          result = decodeBaseline(bytes, context?.ids);
        } else {
          const mode = profile.name === 'Atlas exact' ? {mode: 'exact'} as const : {mode: 'domain', profile} as const;
          bytes = encodeAstra(e.type, e.record, mode, context).bytes;
          result = decodeAstra(bytes, context?.ids);
        }
        assert.equal(result.type, e.type, name);
        assert.deepEqual(validate(e.type, result.record), [], name + ' ' + e.name);
        const verify = name === 'Atlas exact' || name === 'Atlas exact v2' ? {name} : profile;
        verifyProfile(e.type, e.record, result.record, verify, accuracy[name] ??= {});
        rounds++;
        return bytes.length;
      });
      const groups: string[] = ['all', e.type];
      if (e.type === 'observation' && typeof e.record === 'object' && e.record !== null && 'measurement' in e.record) {
        const m = e.record.measurement;
        if (typeof m === 'object' && m !== null && 'type' in m && typeof m.type === 'string') groups.push(m.type);
      }
      for (const group of groups) {
        const key = name + '|' + group;
        const samples = sizes.get(key) ?? [[], []];
        samples[0].push(outcomes[0]);
        samples[1].push(outcomes[1]);
        sizes.set(key, samples);
      }
    }
  }
  const summaries: Record<string, Record<string, Pair>> = {};
  for (const [key, [standalone, shared]] of sizes) {
    const [name, group] = key.split('|');
    (summaries[name] ??= {})[group] = [summarize(standalone), summarize(shared)];
  }
  return { summaries, rounds, accuracy };
}
