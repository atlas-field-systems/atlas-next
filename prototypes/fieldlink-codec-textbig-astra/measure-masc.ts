import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { Reader, Writer } from './bits.ts';
import { readStaticText, tableCosts, writeStaticText } from './text-codec.ts';
const sets = JSON.parse(readFileSync('.models/input.json','utf8')) as Record<string,string[]>;
const rows:Record<string,unknown>={};
for (const [group,texts] of Object.entries(sets)) {
  const start=performance.now();
  const wires=texts.map(t=>{
    const w=new Writer();
    writeStaticText(w,'wide-words-128',t,true);
    return w.done();
  });
  const encoded=performance.now();
  texts.forEach((t,i)=>assert.equal(readStaticText(new Reader(wires[i]),'wide-words-128',true),t));
  const decoded=performance.now();
  rows[group]={n:texts.length,raw:texts.reduce((s,t)=>s+Buffer.byteLength(t),0),
    wire:wires.reduce((s,w)=>s+w.length,0),encode:(encoded-start)/1000,decode:(decoded-encoded)/1000};
}
rows.tableBytes=tableCosts['wide-words-128'];
rows.rssKiB=process.resourceUsage().maxRSS;
rows.serializedBytes=readFileSync('wide-model.json').byteLength;
writeFileSync('.models/measured-MASC.json',JSON.stringify(rows));
