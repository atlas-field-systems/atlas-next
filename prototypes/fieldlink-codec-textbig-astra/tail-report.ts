import type { Results } from './eval.ts';
import { sizeStats } from './tail-study.ts';
import { tableCosts, textModes } from './text-codec.ts';
import type { RecordType } from './schema.ts';

type Table = {headers:string[]; rows:string[][]};
const pct = (n:number) => n.toFixed(1)+'%';
const safe = (s:string) => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const htmlTable = (t:Table) => '<div class="scroll"><table class="plain"><thead><tr>'+
  t.headers.map(h => '<th>'+safe(h)+'</th>').join('')+'</tr></thead><tbody>'+
  t.rows.map(cells => '<tr>'+cells.map((c,i) => i ? '<td>'+safe(c)+'</td>' : '<th>'+safe(c)+'</th>').join('')+'</tr>').join('')+
  '</tbody></table></div>';
const mdTable = (t:Table) => [t.headers,t.headers.map((_,i) => i ? '---:' : '---'),...t.rows]
  .map(cells => '| '+cells.join(' | ')+' |').join('\n');
const important:RecordType[] = ['observation','task','taskQueue','taskStateReport'];
const groups:RecordType[][] = [important,['cancel','command','position','battery','camera'],['contact','registration','assetDescription','setting']];
const key = 'Each cell gives the share over 51 B / p95 bytes / maximum bytes / packets for that maximum. Each type has 300 generated records. The p95 is the 285th smallest value. Packet counts are ceil(record bytes / 51), including the codec header and final padding.';
const labels:Record<string,string> = {observation:'Observation',task:'Task',taskQueue:'Task queue',taskStateReport:'Task state report',
  assetDescription:'Asset description',cancel:'Cancel',position:'Position',battery:'Battery',camera:'Camera',contact:'Contact',
  registration:'Registration',setting:'Setting',command:'Command'};

export function tailReport(r:Results) {
  const buckets = new Map<string,number[]>();
  for (const row of [...r.rows,...r.tail.rows]) {
    const e = r.examples[row.example];
    if (e.source !== 'generated') continue;
    const k = [row.method,e.type,row.context].join('|');
    if (!buckets.has(k)) buckets.set(k,[]);
    buckets.get(k)!.push(row.bytes);
  }
  const selected = ['Atlas exact','Atlas domain exact','Atlas bounded + field extras',...r.tail.methods];
  function matrix(methods:string[], types:RecordType[], ctx=false):Table {
    return {headers:['Method',...types.map(t => labels[t])],rows:methods.map(m => [m,...types.map(t => {
      const s = sizeStats(buckets.get([m,t,ctx].join('|'))!);
      return [pct(s.pct),s.p95,s.max,s.packets].join(' / ');
    })])};
  }
  const main = groups.map(g => matrix(selected,g));
  const text:Table = {
    headers:['Set','Field','Encoding','N','UTF-8 B','Wire B','Wire / UTF-8','Over 51 B','p95 B','Max B','Max packets','Code hits'],
    rows:r.tail.text.filter(s => s.mode === 'raw' || textModes.some(mode => mode === s.mode) || s.mode.startsWith('codes+')).map(s => [s.source,s.kind,s.mode,String(s.count),String(s.utf8),String(s.bytes),pct(100*s.ratio),pct(s.pct),
      String(s.p95),String(s.max),String(s.packets),s.mode.startsWith('codes+') ? s.known+'/'+s.count : '']),
  };
  const notes = [
    ['Interpreting the tail',
      'Text and ID width change different records. Range coding wins among the three text methods on both text sets and the generated record tails. Sequential varint has the fewest over-budget records among the four ID widths in this run. Proposed reason codes add no one-packet fits once text and IDs are compressed and increase the maximum Task from 58 to 59 B. The two tail-best profiles with proposed Core IDs therefore keep reasons as free text. It ties 16-bit IDs on the largest Task queue. The bounded current-fields row is also the standalone range-text ablation. The other single-change rows use the previous bounded layout.',
      'The exact current-fields row is the option that preserves the Protocol record as produced today. Both current-fields rows preserve the original IDs and all text. The bounded rows assume the owner would approve the previously studied precision policy at the point of measurement. Its numerical limits are given below. All Task and Command numbers are exact.',
      'Earlier medians and shared-ID comparators appear later. The 8-bit aliases require prior mappings. Every new layout decodes from its own bytes, selects itself with a one-byte tag, and uses no mapping or previous record. Packet counts measure payload capacity only.'],
    ['Independent text measurements',
      'The 156 unique, hand-written held-out strings were frozen before model construction. They include 86 descriptions and 70 failure reasons. The generator column weights occurrences of the eight possible descriptions and six possible reasons. The two sets are measured separately. Each string is one standalone field with its length or end marker and final byte padding. Wire / UTF-8 is total encoded bytes divided by raw UTF-8 content bytes. A full record can share the last byte with the next field.',
      'Packed uses six bits for each ASCII letter, digit and space, with an escaped literal byte otherwise. The fixed arithmetic coder uses the previous two case-folded character groups for its 96 most frequent contexts and one previous group elsewhere. A 16-bit arithmetic interval encodes printable ASCII, a literal-byte escape, and end of string. Fragments uses 127 entries learned by byte-pair merging, greedy longest-match tokens, and a literal-byte escape. All three preserve Unicode, the byte order mark, and isolated UTF-16 surrogates.',
      'Training used only the English narrative between the Gutenberg delimiters in book 11, with whitespace collapsed. The arithmetic counts and fragment table are checked in. To regenerate the constants, download the pinned text and run python3 build-model.py PATH_TO_TEXT. The script verifies the input SHA-256. Neither evaluation set is a model input. The older zstd comparator still uses its original seeded training procedure.'],
    ['Proposed Core-issued IDs (Q211)',
      'Core issues one sequential, run-scoped unsigned ID for each distinct source identity, starting at zero. The same value is used wherever an identity recurs. IDs cover Tasks, Assets, Objects, and threads, including queue entries. The test adapter issued '+r.tail.issued+' IDs in corpus order across hand-written and generated examples. The decoder returns integers. Only the validator adapter restores source spellings to check existing Protocol constraints.',
      '16, 24 and 32 bits allow 65,536, 16,777,216 and 4,294,967,296 unique IDs per run. The tested unsigned LEB128 covers the same space as uint32, using one byte through 127, two through 16,383, three through 2,097,151, four through 268,435,455, then five. All four require unique allocation and prohibit wraparound within a run. Exhaustion must stop issuance in that namespace. Persisted and delayed records would need an unambiguous run identity before reuse. That envelope is outside the record budget.',
      'Core ownership of thread IDs changes who can originate a thread while disconnected. The owner must decide how an observer obtains an ID, the maximum run population, and cross-run identity rules before treating these rows as a contract. Thread identity today is scoped to the maker and run. All 125 example thread labels are distinct. No maker is present in the record fixture. Sequential issuance reflects this corpus ordering. Later-run varints can exceed two bytes.'],
    ['Proposed failure reason codes',
      'A four-bit category plus an optional exact detail string preserves the message. Code zero carries arbitrary text. For nonzero codes one bit marks whether detail follows. Fifteen canonical phrases are fixed in the prototype. Two use phrases from the pre-existing hand-written Task and state-report examples. The others were authored as candidate categories. No phrases came from fitting a model to the generator or held-out set.',
      'The adapter recognizes a canonical phrase or its exact prefix at a word boundary, preserving all punctuation, case and suffix text. It does not infer an unreported cause or replace operator wording. The structured representation is checked before the original string is reconstructed for the current validator. Generated reasons repeat two matched phrases. None of the 70 independent reasons begins with a canonical phrase. The owner would need to decide whether Assets originate these categories and who owns their meanings. The held-out result gives no evidence of savings for unrestricted prose.'],
    ['Embedded implementation estimates',
      'Packed needs '+tableCosts.packed+' bytes of alphabet ROM, or arithmetic character tests, and a bit accumulator. An encoder can use a 128-byte reverse lookup. The fragment table needs '+tableCosts.fragments+' bytes of ROM with 16-bit offsets and literal fragment data. An encoder can scan candidates and compare a few bytes for each match. Decoding is one lookup and a short copy per token.',
      'The arithmetic model needs '+tableCosts.range.toLocaleString('en-US')+' bytes of ROM for 124 cumulative uint16 tables and a 784-byte context-index table. Encoding needs two integer multiply/divides per interval, renormalization, and deferred-bit output. Decoding adds one division and up to seven threshold comparisons per symbol. Literal escapes cost a second interval. A 32-bit intermediate covers the largest interval product. Arithmetic fields are length-prefixed, requiring a sizing pass or compressed-field buffer on encode.',
      'In streaming C, packed, fragment and arithmetic state is on the order of tens of bytes, excluding input/output buffers and stack. All tables can stay in flash. Packed and fragment length prefixes require a byte count upfront. Conversion from host strings and whole-field TypeScript buffers are excluded. These are layout and operation estimates. Microcontroller cycles, stack high-water marks, and energy have not been measured.'],
    ['Precision, corpus and verification',
      'The bounded layout rounds errors upward to at most 1.20 times the original. A shifted centre stays within 1/16 of the decoded radius, smaller ellipse axis, or scalar error, with containment checked per record. Area vertices move at most 0.08 m and confidence by at most 0.005. Area rounding does not guarantee polygon enclosure. All other fields retain the previous profile guarantees. General error-bounded centres have no additional fixed metre cap in this profile.',
      'The prior generator chose the description independently of both detected kind and sensor. Some RF-only reports described hikers or boats. The same draw now pairs each existing visual phrase with its subject and a camera or human source. This relabels 81 of the 300 evaluated Observations. Seeds, text, numeric fields, IDs, shapes, lengths of queues, and record ordering are preserved. Enum widths preserve all earlier Atlas byte counts. A comparison with the original run confirmed identical sizes and pass/fail outcomes for all 157,000 earlier Atlas rows. String-based and trained comparators changed size in 6,833 other rows.',
      r.rows.length.toLocaleString('en-US')+' original-method round trips plus '+r.tail.rows.length.toLocaleString('en-US')+' standalone tail round trips, '+(r.edgeChecks+r.tail.edgeChecks)+' targeted checks, '+[...r.rows,...r.tail.rows].filter(row => !row.ok).length+' failures. The proposed records are validated against their projected source and checked against the current Protocol after restoring its field types. The new formats are prototype-only.'],
  ];
  const baselineMethods = r.methods.map(m => m.name);
  const supplementary = [false,true].flatMap(ctx => groups.map(g => matrix(baselineMethods,g,ctx)));
  const mdSection = ([h,...paras]:string[]) => '## '+h+'\n\n'+paras.join('\n\n');
  const htmlSection = ([h,...paras]:string[]) => '<h2>'+safe(h)+'</h2>'+paras.map(p => '<p>'+safe(p)+'</p>').join('');
  const trainingUrl = 'https://raw.githubusercontent.com/GITenberg/Alice-s-Adventures-in-Wonderland_11/7f18748e114b994d5d9454d5793581bc0b9cf9d7/11-0.txt';
  const md = ['## Previous Fieldlink tail study',key,mdTable(main[0]),mdSection(notes[0]),...main.slice(1).map(mdTable),
    mdSection(notes[1]),'[Held-out strings](held-out.txt) · [Pinned training text]('+trainingUrl+')',mdTable(text),
    ...notes.slice(2).map(mdSection),'## Earlier methods, full tail measurements',
    ...supplementary.map((t,i) => '<details><summary>'+(i<3?'Standalone':'Shared IDs')+' | '+t.headers.slice(1).join(', ')+'</summary>\n\n'+mdTable(t)+'\n\n</details>'),
    '[Full HTML report](report.html)'].join('\n\n');
  const html = ['<h2>Previous Fieldlink tail study</h2>','<p>'+key+'</p>',htmlTable(main[0]),htmlSection(notes[0]),
    ...main.slice(1).map(htmlTable),htmlSection(notes[1]),'<p><a href="held-out.txt">Held-out strings</a> · <a href="'+trainingUrl+'">Pinned training text</a></p>',
    htmlTable(text),...notes.slice(2).map(htmlSection),'<h2>Earlier methods, full tail measurements</h2>',
    ...supplementary.map((t,i) => '<details><summary>'+(i<3?'Standalone':'Shared IDs')+' | '+t.headers.slice(1).join(', ')+'</summary>'+htmlTable(t)+'</details>')].join('\n');
  return {md,html};
}
