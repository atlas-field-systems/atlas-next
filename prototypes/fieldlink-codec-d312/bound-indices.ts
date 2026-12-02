import { generate } from './corpus.ts';
import { boundIndex } from './domain.ts';

export type BoundKind = 'horizontal' | 'metres' | 'degrees';

function object(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null) throw new Error('invalid numeric training record');
  return Object.fromEntries(Object.entries(value));
}

export function fitBoundIndices() {
  const counts: Record<BoundKind, Map<number, number>> = {
    horizontal: new Map(), metres: new Map(), degrees: new Map(),
  };
  const adopt = (kind: BoundKind, value: unknown) => {
    if (typeof value !== 'number') throw new Error('missing numeric error in training record');
    const code = boundIndex(value);
    if (code >= 0) counts[kind].set(code, (counts[kind].get(code) ?? 0) + 1);
  };
  for (const {record} of generate('observation', 300, 9000)) {
    const measurement = object(object(record).measurement);
    const position = measurement.type === 'point' ? measurement : measurement.observer ? object(measurement.observer) : undefined;
    if (position) {
      const bound = object(position.horizontalError);
      if (bound.type === 'circle') adopt('horizontal', bound.radius);
      else {
        adopt('horizontal', bound.semiMajor);
        adopt('horizontal', bound.semiMinor);
      }
      if (position.altitude) adopt('metres', object(position.altitude).error);
    }
    if (measurement.range) adopt('metres', object(measurement.range).error);
    if (measurement.azimuth) adopt('degrees', object(measurement.azimuth).error);
    if (measurement.elevation) adopt('degrees', object(measurement.elevation).error);
  }
  return {
    horizontal: top(counts.horizontal), metres: top(counts.metres), degrees: top(counts.degrees),
  };
}

function top(counts: Map<number, number>) {
  return [...counts].sort(([a, na], [b, nb]) => nb - na || a - b).slice(0, 8).map(([code]) => code);
}
