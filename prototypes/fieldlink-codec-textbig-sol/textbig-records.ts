import { decodeLayout, encodeLayout } from './atlas-codec.ts';
import { Reader } from './bits.ts';
import { d312Profile, decodeProposed, encodeProposed, type ProposedMethod } from './d312-codec.ts';
import { nextProfile, textbigHeaders } from './next-codec.ts';
import type { RecordType } from './schema.ts';
import type { TailLayout } from './tail-layouts.ts';
import type { TextCodec } from './text-codec.ts';

const counter = {fidelity: 'bounded', threadIds: 'counter'} satisfies ProposedMethod;
const pair = {fidelity: 'bounded', threadIds: 'pair'} satisfies ProposedMethod;
const texts = ['observation', 'task', 'taskStateReport'] satisfies RecordType[];
export const roundedProfile = d312Profile('bounded', true);

export function textbigRecords(text: 'wide-words-128' | TextCodec, threadIds: ProposedMethod['threadIds']) {
  if (typeof text === 'object' && threadIds === 'pair') throw new Error('Static text uses the counter-only layout');
  const method = threadIds === 'counter' ? counter : pair;
  const layouts = texts.map((type, index) => ({
    type, header: textbigHeaders[index],
    profile: type === 'observation' ? roundedProfile : nextProfile(type, 'bounded'),
    tail: {
      ids: 'varint', text, terminalText: true,
      ...(type === 'observation' ? {threadIds} : type === 'task' ? {localIds: true} : {}),
    } satisfies TailLayout,
  }));
  return {
    encode(type: RecordType, record: unknown, makerId?: number) {
      const layout = typeof text === 'object' && layouts.find(spec => spec.type === type);
      if (!layout) return encodeProposed(type, record, method, makerId, true);
      return encodeLayout(type, record, {mode: 'domain', profile: layout.profile}, layout.header, {tail: layout.tail, makerId});
    },
    decode(bytes: Uint8Array, makerId?: number) {
      const reader = new Reader(bytes);
      const header = reader.uint(8);
      const layout = typeof text === 'object' && layouts.find(spec => spec.header === header);
      if (!layout) return decodeProposed(bytes, makerId);
      return decodeLayout(reader, layout.type, {mode: 'domain', profile: layout.profile}, {tail: layout.tail, makerId});
    },
  };
}
