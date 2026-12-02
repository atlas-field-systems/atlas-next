import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validate } from '../../protocol/index.ts';
import { Reader, Writer } from './bits.ts';
import { decode, encodeTail } from './atlas-codec.ts';
import type { Example } from './corpus.ts';
import { packReason, readReason, unpackReason, writeReason, type Reason } from './reason-code.ts';
import { tailMethods, winningText } from './tail-layouts.ts';
import { checkTailEdges } from './tail-edges.ts';
import { readStaticText, allTextModes, writeStaticText, type TextMode } from './text-codec.ts';
import { verifyProfile } from './verify.ts';

type Obj = Record<string,unknown>;
const idKeys = ['assetId','taskId','objectId','threadId'] as const;

// Models issuance in the source corpus once. This adapter never runs inside the codec.
export function changeIds(record: Obj, transform: (id: unknown, namespace:string) => unknown) {
  const out = {...record};
  for (const k of idKeys) if (k in out) out[k] = transform(out[k],k);
  if ('queue' in out) out.queue = (out.queue as unknown[]).map(id => transform(id,'taskId'));
  return out;
}

type TextSample = {kind:'description'|'reason'; value:string; source:'generator'|'held-out'};
function samples(examples: Example[]) {
  const set: TextSample[] = [];
  let kind: TextSample['kind'] = 'description';
  for (const line of readFileSync(new URL('./held-out.txt',import.meta.url),'utf8').split(/\r?\n/)) {
    if (line === '[description]' || line === '[reason]') kind = line === '[description]' ? 'description' : 'reason';
    else if (line) set.push({kind,value:line,source:'held-out'});
  }
  assert.ok(new Set(set.map(s => s.value)).size >= 150);
  for (const e of examples.filter(e => e.source === 'generated')) {
    const r = e.record as Obj;
    for (const kind of ['description','reason'] as const) if (typeof r[kind] === 'string') {
      set.push({kind,value:r[kind],source:'generator'});
    }
  }
  return set;
}

export function sizeStats(bytes: number[]) {
  const sorted = [...bytes].sort((a,b) => a-b);
  const over = sorted.filter(b => b > 51).length;
  const max = sorted.at(-1)!;
  return {count:bytes.length,over,pct:100*over/bytes.length,p95:sorted[Math.ceil(.95*bytes.length)-1],max,
    packets:Math.ceil(max/51),median:sorted[Math.floor(bytes.length/2)]};
}

function compareText(examples: Example[]) {
  const texts = samples(examples);
  const comparisons = [];
  for (const source of ['generator','held-out'] as const) for (const kind of ['all','description','reason'] as const) {
    const group = texts.filter(s => s.source === source && (s.kind === kind || kind === 'all'));
    const modes = ['raw',...allTextModes,...(kind === 'reason' ? ['codes+raw','codes+'+winningText] : [])];
    for (const mode of modes) {
      let known = 0, exact = 0, wireBits = 0;
      const sizes = group.map(({value}) => {
        const w = new Writer();
        if (mode.startsWith('codes+')) {
          const text = mode.slice(6) as TextMode;
          const reason = packReason(value);
          known += +(reason.code !== 0);
          exact += +(reason.detail === undefined);
          writeReason(w,reason,text);
          assert.equal(unpackReason(readReason(new Reader(w.done()),text)),value);
        } else {
          writeStaticText(w,mode as TextMode,value);
          assert.equal(readStaticText(new Reader(w.done()),mode as TextMode),value);
        }
        wireBits += w.bitCount;
        return w.done().length;
      });
      const utf8 = group.reduce((n,s) => n+Buffer.byteLength(s.value),0);
      const bytes = sizes.reduce((a,b) => a+b,0);
      comparisons.push({source,kind,mode,utf8,bytes,wireBits,ratio:bytes/utf8,known,exact,...sizeStats(sizes)});
    }
  }
  return comparisons;
}

export function issueIds(examples: Example[]) {
  const issued = new Map<string,number>();
  const originals: string[] = [];
  function allocate(id: unknown, namespace:string) {
    assert.equal(typeof id,'string');
    // No maker envelope is in the corpus. Thread labels are all distinct here.
    const key = JSON.stringify([namespace,id]);
    if (!issued.has(key)) { issued.set(key,originals.length); originals.push(id as string); }
    return issued.get(key)!;
  }
  const inputs = examples.map(e => changeIds(e.record as Obj,allocate));
  return {inputs, originals, issued: issued.size};
}

export function runTailStudy(examples: Example[]) {
  const edgeChecks = checkTailEdges();
  const {inputs, originals, issued} = issueIds(examples);
  const rows = [];
  for (const method of tailMethods) for (const [example,e] of examples.entries()) {
    const input = {...(method.ids ? inputs[example] : e.record as Obj)};
    if (method.reasons && typeof input.reason === 'string') input.reason = packReason(input.reason);
    try {
      const wire = encodeTail(e.type,input,method);
      const back = decode(wire.bytes); // only the bytes
      assert.equal(back.type,e.type);
      verifyProfile(e.type,input,back.record,method.base);
      // Current Protocol validates a view in its own vocabulary. Projection is checked
      // separately above against the proposed source, including numeric IDs and coded reasons.
      const legacy = method.ids ? changeIds(back.record as Obj,n => originals[n as number]) : {...back.record as Obj};
      if (method.reasons && 'reason' in legacy) legacy.reason = unpackReason(legacy.reason as Reason);
      assert.deepEqual(validate(e.type,legacy),[]);
      verifyProfile(e.type,e.record,legacy,method.base);
      rows.push({example,method:method.name,context:false,bytes:wire.bytes.length,ok:true});
    } catch (error) {
      rows.push({example,method:method.name,context:false,bytes:NaN,ok:false,problem:String(error)});
    }
  }
  return {rows,edgeChecks,issued,methods:tailMethods.map(m => m.name),text:compareText(examples)};
}
export type TailStudy = ReturnType<typeof runTailStudy>;
