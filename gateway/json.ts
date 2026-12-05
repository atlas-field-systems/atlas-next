import { isRecord } from '../shared/record.ts';

export function object(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new Error('Expected an object');
  return value;
}
