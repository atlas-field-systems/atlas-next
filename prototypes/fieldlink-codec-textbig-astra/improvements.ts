import { writeFileSync } from 'node:fs';
import { nextReport } from './next-report.ts';
import { tailReport } from './tail-report.ts';
import { encode } from './atlas-codec.ts';
import type { Results } from './eval.ts';
import type { RecordType } from './schema.ts';

type Sample = { type: RecordType; shape?: string; bytes: number; context: boolean };
const baseName = 'Atlas exact';
const best = 'Atlas bounded + field extras';
const exact = 'Atlas domain exact';
const notes: Record<string, string> = {
  'Atlas exact': 'Existing lossless reference.',
  'Atlas lossy ~1 cm': 'Existing lossy reference.',
  'Atlas native units': 'Keep. A choice bit selects a field-specific integer or the existing exact number encoding.',
  'Atlas exact corners': 'Keep. Local integer offsets or XOR against the first corner’s binary64 retain every original bit.',
  'Atlas exact clock': 'Keep. A compact epoch window saves exactly one byte for every generated timestamp.',
  'Atlas domain exact': 'Best exact combination of native units, local corners and compact timestamps.',
  'Atlas bounded position only': 'Keep in combination. Use the point or observer’s horizontal error to select coordinate precision.',
  'Atlas bounded readings only': 'Keep in combination. Range, altitude, azimuth and elevation use their own errors.',
  'Atlas stated error': 'Both bounded changes together. No change to values lacking an associated error.',
  'Atlas field corners only': 'Keep as opt-in. A global millionth-degree grid caps vertex displacement and makes integer offsets available for computed polygons.',
  'Atlas confidence only': 'Optional. Round confidence to hundredths. Check both fit and median before accepting the loss.',
  'Atlas field precision': 'Alternative. Conservative fixed caps also apply to bounded quantities. Includes field corners and hundredth confidence.',
  'Atlas bounded exact extras': 'Alternative when all unbounded quantities must survive exactly.',
  'Atlas adaptive exact': 'Tied on Observation. Trying all existing exact layouts costs extra encoder work.',
  'Atlas adaptive bounded': 'Rejected for the Observation target. Trying all compatible layouts gave the same median and packet fit as the single combined profile.',
  'Atlas bounded + field extras': 'Smallest measured combination. Adds field corners and hundredth confidence to Atlas bounded exact extras.',
};
const proposals = [
  ['32-bit identifiers', 'Replace UUIDs with 32-bit assigned identifiers, including those on Observations. Requires allocation and collision handling. UUID strings cannot be recovered statelessly.'],
  ['16-bit link Task handles', 'Replace only Task IDs and queue entries. The gateway would own handle allocation, mapping, restart recovery, expiry and safe reuse. A mapped design needs external state.'],
  ['Omit Asset ID on Fieldlink', 'Task and Task queue only. A gateway with an independently identified peer can supply the Asset ID. The ordinary Protocol payload alone cannot. No Asset ID occurs on an Observation.'],
  ['Omit descriptions', 'Drops optional free text and its presence bit. Loses field evidence. Reject.'],
  ['Use receipt time', 'Drops observedAt. Link delay, retries and a disconnected Asset change the apparent observation time. Reject.'],
] as const;
function sizes(samples: Sample[], filter: (s: Sample) => boolean, ctx: boolean) {
  const bytes = samples.filter(s => s.context === ctx && filter(s)).map(s => s.bytes).sort((a, b) => a - b);
  const fit = bytes.filter(n => n <= 51).length;
  return { median: bytes[Math.floor(bytes.length / 2)], fit, share: (100 * fit / bytes.length).toFixed(1) + '%' };
}

export function writeImprovements(r: Results) {
  const samples = new Map<string, Sample[]>();
  const add = (name: string, s: Sample) => {
    if (!samples.has(name)) samples.set(name, []);
    samples.get(name)!.push(s);
  };
  for (const row of r.rows) {
    if (!(row.method in notes)) continue;
    const e = r.examples[row.example];
    if (e.source !== 'generated') continue;
    const shape = (e.record as {measurement?: {type: string}}).measurement?.type;
    add(row.method, { type: e.type, shape, context: row.context, bytes: row.bytes });
  }
  for (const e of r.examples.filter(e => e.source === 'generated')) {
    const record = e.record as Record<string, unknown>;
    const ids = [record.taskId, record.assetId, record.threadId, record.objectId, ...(record.queue as string[] ?? [])].filter(id => typeof id === 'string');
    for (const context of [false, true]) {
      const wire = encode(e.type, e.record, {mode: 'exact'}, context ? {ids} : undefined);
      const bitsAt = (name: string) => wire.spans.find(s => s.path === name)?.bits ?? 0;
      // Keep the ID discriminator and final byte padding. Known IDs remain 8-bit aliases.
      const uuids = ids.filter(id => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)).length;
      const tasks = (record.taskId ? 1 : 0) + (record.queue as string[] ?? []).length;
      const savings = [context ? 0 : uuids * (128 - 32), context ? 0 : tasks * (128 - 16),
        bitsAt('assetId'), e.type === 'observation' ? bitsAt('description') + 1 : 0, bitsAt('observedAt')];
      proposals.forEach(([name], i) => add(name, { type: e.type, context, bytes: Math.ceil((wire.bits - savings[i]) / 8) }));
    }
  }
  const both = (name: string, filter: (s: Sample) => boolean) => [false, true].map(c => sizes(samples.get(name)!, filter, c));
  const med = (name: string, type: RecordType) => both(name, s => s.type === type).map(v => v.median).join('/');
  const row = (name: string, note: string) => {
    const obs = both(name, s => s.type === 'observation');
    const changed = r.recordTypes.filter(t => t !== 'observation' && med(name, t) !== med(baseName, t)).map(t => t + ' ' + med(name, t));
    return '| ' + [name, obs.map(s => s.median).join('/'), obs.map(s => s.share).join('/'), changed.join(', ') || 'same', note].join(' | ') + ' |';
  };
  const byShape = ['point', 'bearing', 'bearing-range', 'range', 'area'].map(shape => '| ' + [shape, ...[baseName, exact, 'Atlas stated error', best].map(m =>
    both(m, s => s.shape === shape).map(s => s.median).join('/'))].join(' | ') + ' |').join('\n');
  const obs = (method: string) => both(method, s => s.type === 'observation').map(s => s.median + ' B, ' + s.fit + '/300 fit (' + s.share + ')').join(' / ');
  const tableHead = '| Method | Observation B | Fit in 51 B | Changed medians on other types, B | Tradeoff |\n|---|---:|---:|---|---|';
  const md = `${nextReport(r).md}

${tailReport(r).md}

## Earlier numerical experiments and median sizes

**Earlier bounded layout** (${best}) gives ${obs(best)}. **Atlas exact baseline** gives ${obs(baseName)}. **Best exact** gives ${obs(exact)}.

Each pair reads **standalone / shared IDs**. Shared IDs are the existing evaluator’s optimistic 8-bit aliases. Standalone decoding uses only the record bytes and codec version. The 51 B cutoff counts the self-identifying header and final byte padding. Transport headers, retries, mapping setup and framing are outside these measurements.

## Measured encodings

${tableHead}
${Object.entries(notes).map(([name, note]) => row(name, note)).join('\n')}

Other-record baseline medians (B) are ${r.recordTypes.filter(t => t !== 'observation').map(t => t + ' ' + med(baseName, t)).join(', ')}. Savings in different rows are measured against the same original records. Differences of medians do not add.

## Observation shape medians

| Shape | Atlas exact | Domain exact | Stated error only | Best combined |
|---|---:|---:|---:|---:|
${byShape}

## Accuracy and ownership

- **Lossless methods** preserve every field, including binary64 values created by computation. The compact timestamp uses a 40-bit millisecond offset from 2020-01-01 UTC and one selector bit. The full 49-bit timestamp is the escape outside that roughly 35-year window. The receiver clock is unused. New wire layouts use previously unassigned record-type slots, which the baseline decoder rejects. A compatibility check exercised all 34 new header bytes, across 240 hand-written payloads.
- **Bounded fields** use the reported radius, ellipse axes, or scalar error. A positive bound rounds upward in an 8-bit logarithmic format. Each decoded bound contains the original and is at most 1.20 times the input. Centre displacement is at most 1/16 of the decoded radius, smaller ellipse axis, or scalar bound (at most 7.5% of the corresponding original). Azimuth distance is circular. Unsupported bounds, zero errors and out-of-range scalar indices use exact values. No assumed sensor accuracy enters this tier.
- **Containment** is checked for every decoded bounded measurement. Keep ellipse orientation exactly. Before quantization both original axes fit within 15/16 of the decoded axes. The remaining 1/16 contains a disk with the maximum centre shift, so the shifted ellipse encloses the original in its local horizontal plane. Horizontal displacement is checked conservatively with 112,000 m per degree on both axes. The optional fixed caps also limit horizontal shifts to 0.08 m and scalar shifts to 0.05 m or degrees.
- **Fields without error metadata** have a separate policy. The field-extras variant moves each area vertex by at most 0.08 m, in its original order, and confidence by at most 0.005 in [0,1]. It sends the unrounded polygon if any two rounded corners coincide. Vertex rounding makes no promise to enclose the original polygon. Altitude bands, ellipse orientations, timestamps, text and identifiers remain exact. All new profiles preserve Commands and non-Observation records exactly. Native units add 1 B to the median Command because map clicks usually need full binary64 and the fallback has a selector bit. The combined profiles use the original Task and Command layouts to avoid this regression.
- **Proposed Protocol change** if a lossy tier becomes the authoritative representation of an already produced Observation. The validator accepts the reconstructed fields, but Core records what was reported. The owner must decide whether an Asset may originate a measurement at the proposed precision and what consumers can assume about it. The numerical caps for unbounded fields are experimental choices, not published sensor specifications.

## Proposed Protocol change estimates

These rows are counterfactual bit budgets against Atlas exact. They remove or resize the relevant spans per input, then repack the final byte. They are excluded from the codec and round-trip count. Each row requires the owner’s decision on identity, data loss or ownership.

${tableHead}
${proposals.map(([name, note]) => row(name, '**Proposed Protocol change.** ' + note)).join('\n')}

## Reproduction

Run \`npm run eval\` in this folder using Node 24, installed dependencies and zstd. The realism correction above preserves the seeds, text and geometry. Medians and fit shares use 300 generated records per type, with the upper middle sample as the median. The evaluator also checks 25 hand-written records. Another ${r.edgeChecks} targeted checks cover zeros, extreme bounds, ellipse aspect ratio, wraparound, protocol date limits, UTF-16, alias overflow and corner collisions. ${r.rows.length.toLocaleString('en-US')} round trips across ${r.methods.length} methods produced **${r.rows.filter(x => !x.ok).length} failures**.  The HTML report includes p95, maximum and per-record results.

[Full report](report.html)
`;
  writeFileSync(new URL('./IMPROVEMENTS.md', import.meta.url), md);
}
