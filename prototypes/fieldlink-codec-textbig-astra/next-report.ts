import { bestMethods, methodName, nextMethods, type NextMethod } from './next-codec.ts';
import { modernSource } from './modern-text.ts';
import { sizeStats } from './tail-study.ts';
import { tableCosts } from './text-codec.ts';
import type { Results } from './eval.ts';
import type { RecordType } from './schema.ts';

const mainTypes: RecordType[] = ['observation', 'task', 'taskQueue', 'taskStateReport'];
const tableHead = ['Layout', 'Observation', 'Task', 'Task queue', 'Task state report'];
const pct = (n: number) => n.toFixed(1) + '%';
const integer = (n: number) => n.toLocaleString('en-US');
const summary = (s: ReturnType<typeof sizeStats>) => [pct(s.pct), s.p95, s.max, s.packets].join(' / ');
const esc = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const mdCell = (s: string) => s.replaceAll('|', '\\|').replaceAll('\n', ' ');
type Table = {head: string[]; rows: string[][]};

export function markdown(table: Table) {
  return [table.head, table.head.map((_, i) => i ? '---:' : '---'), ...table.rows]
    .map(row => '| ' + row.map(mdCell).join(' | ') + ' |').join('\n');
}
export function html(table: Table) {
  const row = (values: string[], heading: boolean) => '<tr>' + values.map((value, i) => {
    const tag = heading || i === 0 ? 'th' : 'td';
    const scope = heading ? ' scope="col"' : i === 0 ? ' scope="row"' : '';
    return '<' + tag + scope + '>' + esc(value) + '</' + tag + '>';
  }).join('') + '</tr>';
  return '<div class="scroll"><table class="plain"><thead>' + row(table.head, true) + '</thead><tbody>'
    + table.rows.map(r => row(r, false)).join('') + '</tbody></table></div>';
}

type Outlier = Results['next']['outliers'][number];
type MeasuredExample = Results['examples'][number];

function object(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value)) : {};
}
export function fieldsFor(e: MeasuredExample) {
  const input = object(e.record);
  if (e.type === 'taskQueue') {
    const count = Array.isArray(input.queue) ? input.queue.length : 0;
    return count + ' Task IDs and one Asset ID';
  }
  if (e.type === 'observation') {
    const m = object(input.measurement);
    const position = m.type === 'point' ? m : object(m.observer);
    const shape = String(m.type);
    const bounds = position.horizontalError ? String(object(position.horizontalError).type) : undefined;
    const geometry = shape === 'area' && Array.isArray(m.corners)
      ? [m.corners.length + ' corners', m.altitudeBand && 'altitude band']
      : [bounds, position.altitude && 'altitude', m.azimuth && 'azimuth', m.elevation && 'elevation', m.range && 'range'];
    const optional = [input.confidence !== undefined && 'confidence', input.objectId && 'Object ID', input.threadId && 'thread ID'];
    return [shape, ...geometry, ...optional].filter(Boolean).join(', ');
  }
  return e.type === 'task' ? [object(input.command).name, input.state, 'Task and Asset IDs'].join(', ') : e.type;
}

export function textOf(e: MeasuredExample) {
  const r = object(e.record);
  return typeof r.description === 'string' ? r.description : typeof r.reason === 'string' ? r.reason : undefined;
}

function outlierRow(o: Outlier, e: MeasuredExample) {
  const payloadText = textOf(e);
  const bits = (path: string) => o.spans.filter(s => s.path.startsWith(path)).reduce((sum, s) => sum + s.bits, 0);
  const textBits = bits('description') + bits('reason');
  const measurementBits = o.spans.filter(s => s.path.startsWith('measurement') || s.path.startsWith('command.')
    || s.path === '.name').reduce((sum, s) => sum + s.bits, 0);
  const queueBits = bits('queue');
  const idBits = ['assetId', 'taskId', 'objectId', 'threadId'].reduce((n, path) => n + bits(path), 0);
  const components = [
    measurementBits && (e.type === 'task' ? 'Command ' : 'geometry ') + measurementBits + ' b',
    queueBits && 'queue ' + queueBits + ' b',
    textBits && 'text ' + textBits + ' b from ' + Buffer.byteLength(payloadText ?? '') + ' UTF-8 B',
    idBits && 'IDs ' + idBits + ' b',
  ].filter(Boolean);
  return [
    e.name, e.source, String(o.bytes), String(Math.ceil(o.bytes / 51)),
    fieldsFor(e), components.join(', '),
  ];
}

const inventoryHead = ['Record', 'Corpus', 'Bytes', 'Packets', 'Fields', 'Main byte costs'];
const sourceLinks = [
  ['ANC MASC 500K source and license', 'https://anc.org/data/masc/'],
  ['Pinned MASC archive', modernSource.url],
  ['Held-out strings', 'held-out.txt'],
  ['Original Alice model source', 'https://raw.githubusercontent.com/GITenberg/Alice-s-Adventures-in-Wonderland_11/7f18748e114b994d5d9454d5793581bc0b9cf9d7/11-0.txt'],
];
const textNames: Record<string, string> = {
  raw: 'Raw with length', packed: 'Six-bit packed', fragments: '127 Alice fragments', range: 'Alice order 1–2',
  'modern-range': 'MASC order 1–2', 'mixed-32': 'MASC mixed order 1–3, small',
  'mixed-128': 'MASC mixed order 1–3, large', 'words-128': 'MASC mixed + 384 words',
  'wide-words-128': 'MASC mixed + 1,792 words', 'sparse-128': 'MASC sparse backoff order 1–5',
  'sparse-words-128': 'MASC sparse backoff + 384 words',
};

type Section = {title: string; text?: string[]; tables?: Table[]};
export function nextReport(r: Results) {
  const buckets = new Map<string, number[]>();
  for (const row of [...r.tail.rows, ...r.next.rows]) {
    const e = r.examples[row.example];
    if (e.source !== 'generated') continue;
    const key = row.method + '|' + e.type;
    const sizes = buckets.get(key) ?? [];
    sizes.push(row.bytes);
    buckets.set(key, sizes);
  }
  function stats(method: string, type: RecordType) {
    const sizes = buckets.get(method + '|' + type);
    if (!sizes) throw new Error('missing measured layout');
    return sizeStats(sizes);
  }
  function previous({fidelity, fields}: Pick<NextMethod, 'fidelity' | 'fields'>) {
    return 'Atlas tail best ' + fidelity + (fields === 'current' ? ' (current fields)' : ' (proposed Core IDs)');
  }
  const configs = [
    {fidelity: 'bounded', fields: 'proposed', title: 'Bounded with proposed Core IDs'},
    {fidelity: 'bounded', fields: 'current', title: 'Bounded with current fields'},
    {fidelity: 'exact', fields: 'proposed', title: 'Exact with proposed Core IDs'},
    {fidelity: 'exact', fields: 'current', title: 'Exact with current fields'},
  ] as const;
  const tails: Section[] = configs.map(config => {
    const methods = nextMethods.filter(m => m.fidelity === config.fidelity && m.fields === config.fields);
    const row = (label: string, method: string) => [label, ...mainTypes.map(type => summary(stats(method, type)))];
    return {title: config.title, tables: [{head: tableHead, rows: [
      row('Previous tail best', previous(config)),
      ...methods.map(m => row(m.name, methodName(m))),
    ]}]};
  });
  const best = bestMethods.find(m => m.fidelity === 'bounded' && m.fields === 'proposed');
  if (!best) throw new Error('missing best bounded layout');
  const bestName = methodName(best);
  const observation = stats(bestName, 'observation');
  const prior = stats(previous(best), 'observation');
  const fullBestInventory = r.next.outliers.filter(o => o.method === bestName).sort((a, b) => b.bytes - a.bytes || a.example - b.example);
  const others = r.recordTypes.filter(type => !mainTypes.includes(type));
  const otherMax = Math.max(...bestMethods.flatMap(m => others.map(type => stats(methodName(m), type).max)));
  const selected = 'The final profiles use the 1,792-word model at the end of each record. It reduces the maximum and packet misses across the primary Observation and Task comparisons. In the exact proposed-ID Observation ablation, the large character-only model fits one additional record and raises p95 and max. The final bounded profiles also compact the original bound indices and test proposed orientation rounding when containment permits. Queue and relative ID experiments apply to the proposed integer IDs. ID pairs occur in Task and Observation.';

  const textTable: Table = {
    head: ['Model', 'C static B', 'Held-out / UTF-8', 'Held-out p95 B', 'Held-out max B', 'Generated / UTF-8', 'Generated max B'],
    rows: Object.entries(textNames).map(([mode, name]) => {
      const test = r.tail.text.find(s => s.source === 'held-out' && s.kind === 'all' && s.mode === mode);
      const gen = r.tail.text.find(s => s.source === 'generator' && s.kind === 'all' && s.mode === mode);
      if (!test || !gen) throw new Error('missing text measurement');
      const flash = mode === 'raw' ? 0 : tableCosts[mode as keyof typeof tableCosts];
      return [name, integer(flash), pct(100 * test.ratio), String(test.p95), String(test.max),
        pct(100 * gen.ratio), String(gen.max)];
    }),
  };
  const text: Section = {
    title: 'Independent text evaluation and embedded costs',
    text: [
      'The 156 held-out strings contain 86 descriptions and 70 reasons. The ratio includes each field’s length, EOS when applicable, and final padding. Generated text repeats eight descriptions and six reasons. The generated ratios describe this corpus, while held-out text measures a broader sample of language. Each full-record table measures the real layout with its own padding.',
      'The MASC model uses ' + integer(modernSource.files) + ' contemporary English written and spoken files from the American National Corpus Project, under CC BY 3.0 US. The pinned archive SHA-256 is ' + modernSource.sha256 + '. The trainer sorts files, normalizes whitespace and fits counts and vocabulary exclusively from the ' + integer(modernSource.bytes) + ' resulting bytes. The generator strings and held-out set did not train any text model. Candidate comparison used the unchanged generated records and measured the held-out set as a check.',
      'The modern order 1–2 baseline changes the source corpus. Mixed rows use the longest available suffix with lower-order smoothing and a compact lowercase alphabet. Four conditional tables encode exact case. A digit token distinguishes runs of digits and codes the original digit uniformly. A literal token preserves other bytes, including Unicode. The word variants code frequent lowercase whole words using a static rank distribution. The sparse trials use frequent predictions and explicit backoff to reach order five within 128 KiB. Their extra backoff cost raised the measured tails, so the final layout uses the wider dense word model.',
      'Terminal text moves the optional free text after all other fields. It uses the record boundary and arithmetic EOS, eliminating the field length and intermediate byte padding. It preserves complete strings and leaves one final byte pad. Per-record source decoding uses the exact same static model for every record with its tag.',
      'C flash estimates count packed, read-only data for one model. 32 KiB fits either order 1–2 model or the small mixed model. 128 KiB fits every individual listed model. The final text table leaves ' + integer(128 * 1024 - tableCosts['wide-words-128']) + ' B before other codec data. The new bound table adds at most 24 B. Counts include uint16 context keys and thresholds with implicit endpoints, case thresholds, vocabulary bytes, offsets, rank thresholds and an encoder word index. Sparse tables use uint32 keys, uint16 offsets, one-byte row sizes and byte pairs. These are text-table budgets, with the remaining number and record layout tables separate.',
      'A streaming C port can keep arithmetic, history, bit cursor and counters in roughly 32–64 B of RAM plus up to 18 B lookahead for word matching, excluding caller input/output and stack. Terminal text permits direct bit output. Length-framed range coding needs a sizing pass or an encoded-field buffer. Flash tables can be read in place.',
      'The older arithmetic coder takes two multiply/divides per coded interval and one additional divide on decode. Mixed models use shifts for 4,096-way intervals and add one case, digit or literal interval where needed. Decode uses up to six CDF comparisons for a character symbol and up to eleven for a 1,792-word rank. Dense context lookup uses up to two binary searches over at most 1,260 keys. Sparse contexts can add up to four lookups and range transitions before the base row. The word encoder scans up to 18 bytes, with a binary lookup at word starts. These estimates describe operations and memory layout. MCU timing and stack usage were unmeasured.',
    ],
    tables: [textTable],
  };
  const queue: Section = {
    title: 'Proposed Core IDs and queue sensitivity',
    text: [
      'Q211 remains an owner proposal. The test adapter allocates one run-scoped sequential uint32 across Assets, Tasks, Objects and threads in first-seen order. The bytes decode into those integers without a mapping. Restoring original strings is an evaluator-only step used to check the current Protocol. Later runs and disconnected originators would require a design for identity and ownership.',
      'Each queue keeps its exact order. Signed gaps use the previous entry plus a coded offset centered on +1. Runs give a starting ID and the number of following consecutive IDs. The shortest-form layout adds a two-bit choice among absolute values, gaps, runs and offsets from the minimum ID. Task and Observation ID pairs encode their second ID relative to their first when cheaper. Both mechanisms reset at every record.',
      'The generator creates distinct IDs per queue and walks each queue in order during proposed-ID allocation. That makes the as-issued IDs consecutive by construction. The table holds record shapes and order fixed as workload inputs and changes only the numeric ID allocation to stress this advantage. The interleaved scenario uses four-step spacing with reversed numeric ordering. The dispersed scenario permutes IDs within 20 bits. The late scenario adds 2²⁸ to the IDs and demonstrates five-byte absolute values.',
    ],
    tables: [{
      head: ['Issuance scenario', 'Encoding', 'Share over / p95 / max / packets'],
      rows: r.next.queueSensitivity.map(s => [s.scenario, s.method, summary(s)]),
    }],
  };
  const uniqueText = [...new Set(fullBestInventory.map(o => textOf(r.examples[o.example])).filter((s): s is string => s !== undefined))];
  const inventory: Section = {
    title: 'Every record still over 51 B in the strongest configuration',
    text: [
      fullBestInventory.length + ' records exceed one packet in Atlas next best bounded with proposed Core IDs, including the hand-written fixtures. '
      + (uniqueText.length === 1 ? 'They all contain the same ' + Buffer.byteLength(uniqueText[0]) + '-byte description. ' : '')
      + 'The table gives measured wire components in bits. Header, timestamp, flags, confidence and final padding account for the rest.',
      ...(uniqueText.length === 1 ? ['“' + uniqueText[0] + '”'] : []),
      'The area rows each carry four vertices. The observer-based rows carry a position and multiple separate error-bounded readings. The bound table saves four bits for each common bound and leaves the decoded value unchanged. The compact-bound-only ablation also leaves an elongated point above 51 B. The extra orientation experiment brings that point under the threshold. The remaining records still need two packets with the tested stateless layouts.',
      'With current fields, 30 UUIDv4 Task IDs and one UUIDv4 Asset ID already contain 3,782 unconstrained bits before list length or tags. That gives a 473 B lower bound for such arbitrary IDs. With proposed IDs, the heaviest bounded misses instead combine prose with geometry. The exact profiles additionally preserve full-precision numeric data, including computed polygons and orientations.',
    ],
    tables: [{head: inventoryHead, rows: fullBestInventory.map(o => outlierRow(o, r.examples[o.example]))}],
  };
  const a = r.next.accuracy;
  const worst = (value: number | undefined) => Number((value ?? 0).toPrecision(6));
  const integrity: Section = {
    title: 'Precision and reproduction',
    text: [
      'Current fields exact preserves all field values and string code units. Proposed IDs exact preserves every value in the proposed integer-ID vocabulary. Bounded Observations preserve or grow every stated error by at most 20%. Position and scalar centre displacement is at most one-sixteenth of the decoded bound, or of the smaller ellipse axis. Earlier bounded rows preserve ellipse orientation. The final bounded experiment proposes a quarter-degree grid with at most 0.125° circular orientation displacement and checks containment on every record. Azimuth error is circular. Where quantization cannot meet the policy, the numerical layout preserves the original values.',
      'For the orientation experiment, the aligned original ellipse fits into a scaled version of the larger ellipse. The leftover margin contains a disk whose radius is centre movement plus absolute angular change in radians times the larger original axis. That radius bounds the displacement of every input point during translation and rotation. The codec sends the exact orientation when that disk does not fit or the exact encoding is shorter.',
      'The separately bounded area and confidence fields retain the combined profile’s 0.08 m maximum per-vertex shift and 0.005 maximum confidence change. Area rounding preserves corner order and tests for collisions. The policy gives a vertex-distance guarantee. All other fields stay exact, including time, altitude bands and Task Command parameters. The bounded precision policy remains experimental.',
      'Largest observed bounded changes across generated cases and fixtures were ' + worst(a.horizontalMetres) + ' m horizontal, '
      + worst(a.orientationDegrees) + '° ellipse orientation, ' + worst(a.altitudeMetres) + ' m altitude, ' + worst(a.rangeMetres) + ' m range, ' + worst(a.azimuthDegrees)
      + '° azimuth, ' + worst(a.elevationDegrees) + '° elevation, ' + worst(a.cornerMetres) + ' m per corner and '
      + worst(a.confidence) + ' confidence. The largest bound growth factor was ' + worst(a.boundFactor) + '×.',
      'Each final layout uses a one-byte tag previously unassigned by the tail codec. The evaluator confirmed that the older tail decoder rejects all ' + r.next.legacyTagsRejected + ' final tags. Other experimental ablations use the next prototype decoder.',
      'The frozen tail corpus and held-out text were copied byte-for-byte. Each main table uses 300 generated records per type and includes the one-byte codec tag and final padding. Hand-written fixtures are checked and included in the oversized-record inventory. The other nine generated types peak at ' + otherMax + ' B across the four final layouts.',
      'Run `npm ci` and `npm run eval` in this folder with Node 24 and zstd. The evaluator checks the original comparisons, previous standalone tail formats and new byte-only round trips. To regenerate modern text tables, download the pinned archive and run `python3 build-modern-model.py PATH_TO_ARCHIVE`. The bound tables use only numeric bounds from the separate Observation seed 9000 and are recomputed and checked during eval.',
      integer(r.rows.length + r.tail.rows.length + r.next.rows.length) + ' round trips, '
      + integer(r.edgeChecks + r.tail.edgeChecks + r.next.edgeChecks) + ' targeted edge checks and '
      + [...r.rows, ...r.tail.rows, ...r.next.rows].filter(row => !row.ok).length + ' failures.',
    ],
  };

  const intro = 'Each cell shows share over 51 B / p95 bytes / maximum bytes / packets for that maximum. '
    + 'The strongest bounded Observation result moves from ' + prior.over + ' to ' + observation.over
    + ' oversized records out of 300. Proposed Core IDs are labeled throughout.';
  const sections = [...tails, {title:'Final layout choice', text:[selected]}, text, queue, inventory, integrity];
  const renderMarkdown = (section: Section) => [
    '## ' + section.title, ...(section.text ?? []), ...(section.tables ?? []).map(markdown),
  ].join('\n\n');
  const renderHtml = (section: Section) => '<h2>' + esc(section.title) + '</h2>'
    + (section.text ?? []).map(p => '<p>' + esc(p) + '</p>').join('') + (section.tables ?? []).map(html).join('');
  const otherInventories = bestMethods.filter(m => methodName(m) !== bestName).map(method => {
    const key = methodName(method);
    const rows = r.next.outliers.filter(o => o.method === key).sort((a, b) => b.bytes - a.bytes || a.example - b.example);
    return {name: key, rows: rows.map(o => outlierRow(o, r.examples[o.example]))};
  });
  const maxScale = Math.max(...mainTypes.map(type => stats(previous(best), type).max));
  const maxChart = '<h2>Worst generated record sizes with proposed IDs</h2>'
    + '<p>Bounded layouts. The dashed line marks the 51 B packet budget.</p>'
    + '<div class="tail-chart">' + mainTypes.map((type, i) => {
      const sizes = [stats(previous(best), type).max, stats(bestName, type).max];
      return '<div class="tail-chart-group"><strong>' + tableHead[i + 1] + '</strong>'
        + sizes.map((bytes, j) => '<div class="tail-chart-row"><span>' + (j ? 'Next' : 'Previous') + '</span>'
          + '<div class="tail-chart-track"><div class="tail-chart-bar ' + (j ? 'next' : '') + '" style="width:'
          + 100 * bytes / maxScale + '%"></div><div class="tail-chart-marker" style="left:'
          + 100 * 51 / maxScale + '%"></div></div><span>' + bytes + ' B</span></div>').join('') + '</div>';
    }).join('') + '</div>';
  const appendix = otherInventories.map(({name, rows}) => '<details><summary>' + esc(name) + ' · ' + rows.length
    + ' oversized records</summary>' + html({head: inventoryHead, rows}) + '</details>').join('');
  return {
    md: ['# Fieldlink codec next', intro, ...sections.map(renderMarkdown),
      sourceLinks.map(([label, url]) => '[' + label + '](' + url + ')').join(' · '),
      'The HTML report also lists oversized records for the other three final configurations.',
      '[Full HTML report](report.html)'].join('\n\n'),
    html: '<h1>Fieldlink codec next</h1><p>' + esc(intro) + '</p>' + sections.map(renderHtml).join('')
      + maxChart + '<p>' + sourceLinks.map(([label, url]) => '<a href="' + url + '">' + esc(label) + '</a>').join(' · ') + '</p>'
      + '<h2>Oversized records in the other final configurations</h2>' + appendix,
  };
}
