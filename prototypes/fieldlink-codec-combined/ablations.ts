import assert from 'node:assert/strict';
import { validate } from '../../protocol/index.ts';
import { decodeLayout, encodeLayout, type Context } from './atlas-codec.ts';
import { Reader } from './bits.ts';
import { fitted } from './combined-codec.ts';
import type { Compression } from './compression.ts';
import type { Example } from './corpus.ts';
import { astraProfile, combinedProfile, type Fidelity } from './layouts.ts';
import { contexts } from './measurement.ts';
import { summarize, type Measurement } from './comparison.ts';
import type { Probe, Trial } from './train.ts';
import type { RecordType } from './schema.ts';
import { verifyProfile } from './verify.ts';

type Row = {type: RecordType; fidelity: Fidelity; trials: Probe[]};
type Measured = Trial & {evalSaved: [number, number]};

function withoutTables(compression: Compression): Compression {
  const {native, implicit, suffixes} = compression.numbers ?? {};
  return {
    epoch: compression.epoch, uuid4: compression.uuid4, gamma: compression.gamma, corners: compression.corners,
    numbers: compression.numbers ? {native, implicit, suffixes} : undefined,
  };
}

export function ablations(examples: Example[], choices: Row[]) {
  const observationWithoutTables: Partial<Record<Fidelity, [Measurement, Measurement]>> = {};
  let rounds = 0;
  const trials = choices.map(({type, fidelity, trials}) => {
    const base = astraProfile(type, fidelity);
    const profile = combinedProfile(type, {fidelity, tuning: 'fitted'}, fitted);
    const rows = examples.filter(e => e.type === type).map(e => ({ e, context: contexts(e) }));
    function size(e: Example, compression: Compression, context?: Context) {
      const mode = {mode: 'domain', profile: {...base, compression}} as const;
      const {bytes} = encodeLayout(type, e.record, mode, 0, context);
      const reader = new Reader(bytes);
      reader.uint(8);
      const result = decodeLayout(reader, type, mode, context);
      assert.deepEqual(validate(type, result.record), [], e.name);
      verifyProfile(type, e.record, result.record, mode.profile);
      rounds++;
      return bytes.length;
    }
    if (!profile.compression) throw new Error('missing combined layout');
    const final = profile.compression;
    const total = (compression: Compression): [Measurement, Measurement] =>
      [summarize(rows.map(({e, context}) => size(e, compression, context[0]))),
        summarize(rows.map(({e, context}) => size(e, compression, context[1])))];
    if (type === 'observation') observationWithoutTables[fidelity] = total(withoutTables(final));
    if (!trials.length) return {type, fidelity, measured: []};
    const [a, b] = total(final);
    const measured: Measured[] = trials.map(({alternate, ...trial}) => {
      const [x, y] = total(alternate);
      const sign = trial.kept ? 1 : -1;
      return {...trial, evalSaved: [sign * (x.bytes - a.bytes), sign * (y.bytes - b.bytes)]};
    });
    return {type, fidelity, measured};
  });
  return {trials, observationWithoutTables, rounds};
}
