import { generate, type Example } from './corpus.ts';
import { records, recordTypes, type Field } from './schema.ts';

export const perType = 300;
export const trainingSeed = 9000;
export const evalSeed = 1000;
export const unseenSeeds = [21000, 31000, 41000, 51000];

export function corpus(seed: number): Example[] {
  return recordTypes.flatMap((type, index) => generate(type, perType, seed + index));
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function sharedIds(field: Field, value: unknown): string[] {
  const ids = new Set<string>();
  function visit(field: Field, value: unknown) {
    if (field.t === 'id' && typeof value === 'string') ids.add(value);
    else if (field.t === 'arr' && Array.isArray(value)) {
      for (const item of value) visit(field.item, item);
    } else if (field.t === 'obj' && isObject(value)) {
      for (const [key, sub] of Object.entries(field.fields)) {
        if (key in value) visit(sub, value[key]);
      }
    } else if (field.t === 'union' && isObject(value)) {
      const tag = value[field.tag];
      if (typeof tag === 'string' && Object.hasOwn(field.cases, tag)) visit(field.cases[tag], value);
    }
  }
  visit(field, value);
  return [...ids];
}

export function contexts(example: Example) {
  return [undefined, { ids: sharedIds(records[example.type], example.record) }] as const;
}
