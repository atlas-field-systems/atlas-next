import { profiles, type Profile } from './domain.ts';
import type { RecordType } from './schema.ts';
import { idWidths, type IdWidth } from './short-id.ts';
import type { QueueEncoding } from './queue-id.ts';
import { textModes, type TextMode } from './text-codec.ts';

export type ThreadWire = 'pair' | 'counter';
export type TailLayout = { threadIds?: ThreadWire; text?: TextMode; ids?: IdWidth; reasons?: boolean; terminalText?: boolean; queue?: QueueEncoding; localIds?: boolean };
export type TailMethod = TailLayout & { name: string; base: Profile };
export const exact = profiles.find(p => p.name === 'Atlas domain exact')!;
export const bounded = profiles.find(p => p.name === 'Atlas bounded + field extras')!;
// For the measured run, these choices minimize one-packet misses among their alternatives.
export const winningText = 'range';
export const winningId = 'varint';
export const tailMethods: TailMethod[] = [
  ...textModes.map(text => ({ name:'Text '+text, base:bounded, text })),
  ...idWidths.map(ids => ({ name:'Proposed Core ID '+ids, base:bounded, ids })),
  { name:'Proposed reason codes', base:bounded, reasons:true },
  ...[exact,bounded].flatMap(base => {
    const label = base === exact ? 'exact' : 'bounded';
    return [
      {name:'Atlas tail best '+label+' (current fields)',base,text:winningText},
      {name:'Atlas tail best '+label+' (proposed Core IDs)',base,text:winningText,ids:winningId},
      {name:'Tail '+label+' (proposed IDs + codes)',base,text:winningText,ids:winningId,reasons:true},
    ] as TailMethod[];
  }),
];

export function applicable(type: RecordType, layout: TailLayout): TailLayout | undefined {
  const hasReason = type === 'task' || type === 'taskStateReport';
  const hasText = type === 'observation' || hasReason;
  const hasId = hasText || type === 'taskQueue' || type === 'cancel';
  const text = hasText ? layout.text : undefined;
  const reasons = hasReason ? layout.reasons : undefined;
  const ids = hasId ? layout.ids : undefined;
  if (text || ids || reasons) return {text, ids, reasons};
}
