import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { validate } from '../../protocol/index.ts';
import type { Example } from './corpus.ts';
import { d312Profile, encodeProposed } from './d312-codec.ts';
import { issueProposedIds, matchesShape, shapes } from './d312-study.ts';
import { decodeNeural, encodeNeural } from './neural-wire.ts';
import { longestNotesForSensor, makeEvaluationCorpus } from './realistic-corpus.ts';
import { sizeStats } from './tail-study.ts';
import { verifyProfile, type Accuracy } from './verify.ts';

type Fields = Record<string,unknown>;
const all = makeEvaluationCorpus();
const ids = issueProposedIds(all);
const bounded = {fidelity:'bounded',threadIds:'counter'} as const;
function python(action:string, items:string[]) {
  return JSON.parse(execFileSync('.venv/bin/python',['fields.py',action],{
    input:JSON.stringify(items),encoding:'utf8',maxBuffer:32*1024*1024,env:{...process.env,OMP_NUM_THREADS:'1'},
  }));
}
function capacityFixtures() {
  const observations = all.flatMap((e,i) => e.type === 'observation' && e.source === 'generated' ? [{...ids.records[i],name:e.name}] : []);
  return shapes.map(shape => {
    const group = observations.filter(o => matchesShape(o.input,shape)).map(o => ({...o,
      size:encodeProposed('observation',{...o.input,description:''},{...bounded,threadIds:'pair'},o.makerId).bits,
    })).sort((a,b)=>a.size-b.size);
    const mid = group[Math.floor(group.length/2)];
    return {shape,mid,notes:longestNotesForSensor(mid.input.sensor)};
  });
}
function prefixes(s:string) {
  const out=[''];
  for (const c of s) out.push(out.at(-1)!+c);
  return out;
}
const fixtures = capacityFixtures();
// Keep the five original notes and also measure the first miss on a longer
// sequence of same-sensor notes when the entire original already fits.
function continued(notes: {text:string}[], i:number) {
  let text=notes[i].text;
  for (let j=1;Array.from(text).length<300;j++) text+=' '+notes[(i+j)%notes.length].text;
  return Array.from(text).slice(0,300).join('');
}
const probes = [...new Set(fixtures.flatMap(f=>f.notes.flatMap((_,i)=>prefixes(continued(f.notes,i)))))];
if (process.argv.includes('--prepare-prefixes')) {
  const encoded = python('prefixes',probes);
  writeFileSync('.models/encoded-prefixes.json',JSON.stringify(encoded));
} else {
  const fields: Record<string,string> = JSON.parse(readFileSync('.models/encoded-corpus.json','utf8'));
  const probeFields: Record<string,string> = JSON.parse(readFileSync('.models/encoded-prefixes.json','utf8'));
  const lookup = (map:Record<string,string>,s:string) => {
    assert.ok(Object.hasOwn(map,s),'missing encoded text');
    return map[s];
  };
  const wires = all.map((ex,i) => {
    const {input,makerId} = ids.records[i];
    return encodeNeural(ex.type,input,makerId,text => lookup(fields,text));
  });
  const slices:string[]=[];
  const reconstructed = wires.map((w,i) => {
    let slot:number|undefined;
    const back=decodeNeural(w.bytes,ids.records[i].makerId,bits => {
      assert.equal(slot,undefined,'expected at most one terminal field');
      slot=slices.length;
      slices.push(bits);
      return '';
    });
    return {back,slot};
  });
  // These inputs contain only the bits extracted from the padded record. A new
  // process decodes them in reverse order with no source string or encoder state.
  const decoded:string[]=python('decode',slices.reverse()).reverse();
  const accuracy:Accuracy={};
  const byType=(ex:Example)=>ex.type;
  const types=['all',...new Set(all.map(byType))];
  const sizes:number[][]=[[],[]];
  all.forEach((ex,i) => {
    const {input,makerId}=ids.records[i];
    const {back,slot}=reconstructed[i];
    assert.equal(back.type,ex.type);
    const record=back.record as Fields;
    if (slot!==undefined) record[back.type==='observation' ? 'description' : 'reason']=decoded[slot];
    const profile=ex.type==='observation' ? d312Profile('bounded') : {name:'exact'};
    verifyProfile(ex.type,input,record,profile,accuracy);
    const restored=ids.restore(record);
    assert.deepEqual(validate(ex.type,restored),[]);
    verifyProfile(ex.type,ex.record,restored,profile);
    sizes[0].push(encodeProposed(ex.type,input,bounded,makerId).bytes.length);
    sizes[1].push(wires[i].bytes.length);
  });
  assert.equal(slices.length,decoded.length);
  const tail=sizes.map(series=>Object.fromEntries(types.map(type=>{
    const subset=series.filter((_,i)=>type==='all' || all[i].type===type);
    return [type,{...sizeStats(subset),totalPackets:subset.reduce((v,b)=>v+Math.ceil(b/51),0)}];
  })));
  const limits=fixtures.map(({shape,mid,notes})=>{
    const series=['MASC','neural'].map(model=>notes.map((note,i)=>{
      const ps=prefixes(continued(notes,i));
      const first=ps.findIndex(description=>{
        const probe={...mid.input,detectedKind:note.kind,description};
        const w=model==='MASC' ? encodeProposed('observation',probe,bounded,mid.makerId)
          : encodeNeural('observation',probe,mid.makerId,s=>lookup(probeFields,s));
        return w.bytes.length>51;
      });
      const fit=first<0 ? ps.length-1 : first-1;
      return {fit,full:first<0,originalLength:Array.from(note.text).length};
    }).sort((a,b)=>a.fit-b.fit));
    return {shape,fixture:mid.name,series};
  });
  writeFileSync('.models/tail.json',JSON.stringify({tail,limits,accuracy,records:all.length,slices:slices.length}));
  console.log(`${all.length} neural record round trips, ${slices.length} decoded text fields, 0 failed`);
}
