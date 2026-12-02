// The batch evaluator supplies Python's text codec as callbacks. The tag and the
// Fieldlink sender identify the entire layout. Each text is the final field.
import { decodeLayout, encodeLayout } from './atlas-codec.ts';
import { Reader } from './bits.ts';
import { d312Profile, decodeProposed, encodeProposed } from './d312-codec.ts';
import { neuralHeaders, nextProfile } from './next-codec.ts';
import type { RecordType } from './schema.ts';
import type { TailLayout } from './tail-layouts.ts';

const bounded = {fidelity:'bounded', threadIds:'counter'} as const;
const layouts = (['observation','task','taskStateReport'] as const).map((type,i) => ({
  type, tag: neuralHeaders[i],
  profile: type === 'observation' ? d312Profile('bounded') : nextProfile(type,'bounded'),
  tail: {ids:'varint', terminalText:true, localIds:type === 'task',
    threadIds:type === 'observation' ? 'counter' : undefined} satisfies TailLayout,
}));

export function encodeNeural(type: RecordType, input: unknown, makerId: number | undefined, encodeText: (s:string)=>string) {
  const layout = layouts.find(l => l.type === type);
  return layout ? encodeLayout(type,input,{mode:'domain',profile:layout.profile},layout.tag,{makerId,tail:layout.tail,encodeText})
    : encodeProposed(type,input,bounded,makerId);
}

export function decodeNeural(bytes: Uint8Array, makerId: number | undefined, decodeText: (bits:string)=>string) {
  const r = new Reader(bytes);
  const tag = r.uint(8);
  const layout = layouts.find(l => l.tag === tag);
  return layout ? decodeLayout(r,layout.type,{mode:'domain',profile:layout.profile},{makerId,tail:layout.tail,decodeText})
    : decodeProposed(bytes,makerId);
}
