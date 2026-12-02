import { decodeLayout, encodeLayout } from './atlas-codec.ts';
import { Reader } from './bits.ts';
import type { Profile } from './domain.ts';
import type { Fidelity } from './layouts.ts';
import { bestMethods, d312ObservationHeaders, decodeNext, encodeNext, nextProfile } from './next-codec.ts';
import type { RecordType } from './schema.ts';
import type { TailLayout, ThreadWire } from './tail-layouts.ts';

export type ThreadId = {makerId: number; counter: number};

export const proposedMethods = (['exact', 'bounded'] satisfies Fidelity[]).flatMap(fidelity =>
  (['pair', 'counter'] satisfies ThreadWire[]).map(threadIds => ({fidelity, threadIds})));
export type ProposedMethod = typeof proposedMethods[number];

const layouts = proposedMethods.map((method, index) => ({
  method,
  tag: d312ObservationHeaders[index],
  profile: d312Profile(method.fidelity),
  tail: {ids: 'varint', text: 'wide-words-128', terminalText: true, threadIds: method.threadIds} satisfies TailLayout,
}));
const byTag = new Map(layouts.map(layout => [layout.tag, layout]));

export function d312Profile(fidelity: Fidelity, roundCorners = false): Profile {
  const bounded = fidelity === 'bounded';
  const profile = nextProfile('observation', fidelity, bounded, bounded);
  // D315 governs corner rounding. Confidence stays at its source precision.
  const corners = roundCorners ? 'field' : 'exact';
  return bounded ? {...profile, confidence: false, corners} : profile;
}

export function proposedName({fidelity, threadIds}: ProposedMethod) {
  return 'D312/D313 ' + fidelity + (threadIds === 'pair' ? ' (full pair)' : ' (counter only)');
}

export function encodeProposed(type: RecordType, record: unknown, method: ProposedMethod, makerId?: number, roundCorners = false) {
  if (type !== 'observation') {
    const existing = bestMethods.find(m => m.fields === 'proposed' && m.fidelity === method.fidelity);
    if (!existing) throw new Error('missing proposed Core ID layout');
    return encodeNext(type, record, existing);
  }
  const layout = layouts.find(({method: m}) => m.fidelity === method.fidelity && m.threadIds === method.threadIds);
  if (!layout) throw new Error('unknown D312 layout');
  const profile = roundCorners ? d312Profile(method.fidelity, true) : layout.profile;
  return encodeLayout(type, record, {mode: 'domain', profile}, layout.tag, {tail: layout.tail, makerId});
}

export function decodeProposed(bytes: Uint8Array, makerId?: number) {
  const reader = new Reader(bytes);
  const layout = byTag.get(reader.uint(8));
  if (!layout) return decodeNext(bytes);
  return decodeLayout(reader, 'observation', {mode: 'domain', profile: layout.profile}, {tail: layout.tail, makerId});
}
