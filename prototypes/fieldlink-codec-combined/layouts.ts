import { profiles, profileFor, type Profile } from './domain.ts';
import { recordTypes, type RecordType } from './schema.ts';
import type { Compression } from './compression.ts';

export type Fidelity = 'exact' | 'bounded';
export type Layouts = { exact: Record<RecordType, Compression>; boundedObservation: Compression };
export type Version = { fidelity: Fidelity; tuning: 'fitted' | 'general' };

export const methods = {
  'Atlas combined exact': { fidelity: 'exact', tuning: 'fitted' },
  'Atlas combined bounded': { fidelity: 'bounded', tuning: 'fitted' },
  'Atlas combined exact (general rules)': { fidelity: 'exact', tuning: 'general' },
  'Atlas combined bounded (general rules)': { fidelity: 'bounded', tuning: 'general' },
} satisfies Record<string, Version>;

export function astraProfile(type: RecordType, fidelity: Fidelity): Profile {
  const name = fidelity === 'exact' ? 'Atlas domain exact' : 'Atlas bounded + field extras';
  const profile = profiles.find(p => p.name === name);
  if (!profile) throw new Error('missing Astra profile');
  return profileFor(type, profile) ?? { name: 'Atlas exact' };
}

export function generalRules(type: RecordType, fidelity: Fidelity): Compression {
  const astra = astraProfile(type, fidelity);
  return {
    numbers: { implicit: true, native: astra.units },
    ...(astra.time ? { epoch: 36 } : {}),
    ...(['observation', 'task', 'taskQueue', 'taskStateReport', 'cancel'].includes(type) ? { uuid4: true } : {}),
  };
}

export function combinedProfile(type: RecordType, version: Version, fitted: Layouts): Profile {
  const { fidelity, tuning } = version;
  const astra = astraProfile(type, fidelity);
  const compression = tuning === 'general' ? generalRules(type, fidelity)
    : type === 'observation' && fidelity === 'bounded' ? fitted.boundedObservation : fitted.exact[type];
  return { ...astra, compression };
}

export function layoutHeader(type: RecordType, {fidelity, tuning}: Version) {
  if (tuning === 'general' && type === 'observation') return fidelity === 'exact' ? 252 : 254;
  const secondSlot = tuning === 'general' || (type === 'observation' && fidelity === 'bounded');
  return recordTypes.indexOf(type) * 16 + (secondSlot ? 14 : 12);
}
