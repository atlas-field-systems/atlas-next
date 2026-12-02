import { decodeLayout, encodeLayout, spareTailHeaders } from './atlas-codec.ts';
import { Reader } from './bits.ts';
import { combinedProfile, type Fidelity, type Layouts } from './layouts.ts';
import { recordTypes, type RecordType } from './schema.ts';
import type { TailLayout } from './tail-layouts.ts';
import type { TextMode } from './text-codec.ts';
import tables from './fitted.json' with {type:'json'};

export type NextMethod = {
  name: string;
  fidelity: Fidelity;
  fields: 'current' | 'proposed';
  layout: TailLayout;
  compactBounds?: boolean;
  ellipseOrientation?: boolean;
};

function methodsFor(fidelity: Fidelity, fields: NextMethod['fields']): NextMethod[] {
  const proposed = fields === 'proposed';
  const ids: TailLayout = proposed ? {ids: 'varint'} : {};
  const method = (name: string, layout: TailLayout) => ({name, fidelity, fields, layout: {...ids, ...layout}});
  const text = (name: string, model: TextMode) => method(name, {text: model});
  return [
    text('Combined layouts', 'range'),
    text('Modern text', 'modern-range'),
    text('Mixed contexts ≤32 KiB', 'mixed-32'),
    text('Mixed contexts ≤128 KiB', 'mixed-128'),
    text('Static word list ≤128 KiB', 'words-128'),
    text('Wider static word list ≤128 KiB', 'wide-words-128'),
    method('Terminal sparse contexts', {text: 'sparse-128', terminalText: true}),
    method('Terminal sparse word list', {text: 'sparse-words-128', terminalText: true}),
    method('Terminal mixed contexts', {text: 'mixed-128', terminalText: true}),
    method('Terminal 384-word list', {text: 'words-128', terminalText: true}),
    method('Terminal text', {text: 'wide-words-128', terminalText: true}),
    ...(proposed ? [
      method('Queue signed gaps', {text: 'wide-words-128', terminalText: true, queue: 'gaps'}),
      method('Queue runs', {text: 'wide-words-128', terminalText: true, queue: 'runs'}),
      method('Queue shortest form', {text: 'wide-words-128', terminalText: true, queue: 'adaptive'}),
      method('Relative ID pair', {text: 'wide-words-128', terminalText: true, queue: 'adaptive', localIds: true}),
    ] : []),
    ...(fidelity === 'bounded' ? [{
      ...method('Compact bound indices', {text: 'wide-words-128', terminalText: true,
        ...(proposed ? {queue: 'adaptive', localIds: true} : {})}), compactBounds: true,
    }] : []),
    {...method('Atlas next best', {text: 'wide-words-128', terminalText: true,
      ...(proposed ? {queue: 'adaptive', localIds: true} : {})}),
      compactBounds: fidelity === 'bounded', ellipseOrientation: fidelity === 'bounded'},
  ];
}

export const nextMethods = (['exact', 'bounded'] satisfies Fidelity[]).flatMap(fidelity =>
  (['current', 'proposed'] satisfies NextMethod['fields'][]).flatMap(fields => methodsFor(fidelity, fields)));

export function methodName(method: NextMethod) {
  return method.name + ' ' + method.fidelity + (method.fields === 'current' ? ' (current fields)' : ' (proposed Core IDs)');
}
export const bestMethods = nextMethods.filter(method => method.name === 'Atlas next best');

function layoutFor(type: RecordType, layout: TailLayout): TailLayout {
  const hasText = type === 'observation' || type === 'task' || type === 'taskStateReport';
  const hasId = hasText || type === 'taskQueue' || type === 'cancel';
  return {
    text: hasText ? layout.text : undefined,
    terminalText: hasText ? layout.terminalText : undefined,
    ids: hasId ? layout.ids : undefined,
    queue: type === 'taskQueue' ? layout.queue : undefined,
    localIds: type === 'task' || type === 'observation' ? layout.localIds : undefined,
  };
}

export function nextProfile(type: RecordType, fidelity: Fidelity, compactBounds = false, ellipseOrientation = false) {
  const profile = combinedProfile(type, {fidelity, tuning: 'fitted'}, tables as Layouts);
  return type === 'observation' && fidelity === 'bounded'
    ? {...profile, compression: {...profile.compression, compactBounds, ellipseOrientation}} : profile;
}

type WireLayout = {
  header: number;
  type: RecordType;
  profile: ReturnType<typeof nextProfile>;
  layout: TailLayout;
};

// The prototype version has its own one-byte tag space. Each tag selects the
// record type and full layout, including the text table and ID representation.
const byHeader: WireLayout[] = [];
const byLayout = new Map<string, WireLayout>();
function wireKey(type: RecordType, method: NextMethod) {
  const fidelity = type === 'observation' ? method.fidelity : 'exact';
  const compact = type === 'observation' && fidelity === 'bounded' && method.compactBounds === true;
  const rotate = type === 'observation' && fidelity === 'bounded' && method.ellipseOrientation === true;
  return JSON.stringify([type, fidelity, compact, rotate, layoutFor(type, method.layout)]);
}
function register(type: RecordType, method: NextMethod, key: string, header: number) {
  const profile = nextProfile(type, method.fidelity, method.compactBounds, method.ellipseOrientation);
  const spec = {header, type, profile, layout: layoutFor(type, method.layout)};
  byHeader[header] = spec;
  byLayout.set(key, spec);
}

// Keep the final layouts on previously unused tags. The experiment runner also
// needs many ablation tags, which only the next prototype decoder recognizes.
let reservedIndex = 0;
for (const type of recordTypes) for (const method of bestMethods) {
  const key = wireKey(type, method);
  if (byLayout.has(key)) continue;
  const header = spareTailHeaders[reservedIndex++];
  if (header === undefined) throw new Error('reserved tag space exhausted');
  register(type, method, key, header);
}
export const d312ObservationHeaders = Object.freeze(spareTailHeaders.slice(reservedIndex, reservedIndex + 4));
if (d312ObservationHeaders.length !== 4) throw new Error('D312 tag space exhausted');
// One fixed static text table per experimental build. Keep its tags distinct.
export const textbigHeaders = Object.freeze(spareTailHeaders.slice(reservedIndex + 4, reservedIndex + 7));
if (textbigHeaders.length !== 3) throw new Error('Static text tag space exhausted');
const studyHeaders = new Set([...d312ObservationHeaders, ...textbigHeaders]);
let experimentHeader = 0;
for (const type of recordTypes) for (const method of nextMethods) {
  const key = wireKey(type, method);
  if (byLayout.has(key)) continue;
  while (byHeader[experimentHeader] || studyHeaders.has(experimentHeader)) experimentHeader++;
  if (experimentHeader >= 256) throw new Error('prototype tag space exhausted');
  register(type, method, key, experimentHeader++);
}

export function encodeNext(type: RecordType, record: unknown, method: NextMethod) {
  const spec = byLayout.get(wireKey(type, method));
  if (!spec) throw new Error('unregistered Atlas next layout');
  return encodeLayout(type, record, {mode: 'domain', profile: spec.profile}, spec.header, {tail: spec.layout});
}

export function decodeNext(bytes: Uint8Array) {
  const reader = new Reader(bytes);
  const spec = byHeader[reader.uint(8)];
  if (!spec) throw new Error('unknown Atlas next layout');
  return decodeLayout(reader, spec.type, {mode: 'domain', profile: spec.profile}, {tail: spec.layout});
}
