import { writeFileSync } from 'node:fs';
import { boundedName, exactName, generalBounded, generalExact, names, type Measurement } from './comparison.ts';
import { evalSeed, trainingSeed } from './measurement.ts';
import type { Results } from './eval.ts';
import type { Idea } from './train.ts';
import type { Accuracy } from './verify.ts';

const baseline = 'Atlas exact';
const short = ['Baseline', 'Sol v2', 'Astra exact', 'Astra bounded', 'Combined exact', 'Combined bounded', 'General exact', 'General bounded'];
const shapes = ['point', 'bearing', 'bearing-range', 'range', 'area'];
const ideas: Record<Idea, string> = {
  implicit: 'Implicit decimal prefix and high bit', scales: 'Per-kind decimal scale prefix',
  fixed: 'Fixed scale and width grids', literals: 'Error literals', exponents: 'Float exponent windows',
  suffixes: 'Float suffix trimming', rice: 'Rice-coded decimal widths', epoch: 'Clock',
  uuid4: 'UUIDv4 fixed bits', gamma: 'Gamma array lengths', presence: 'Observation presence masks',
  tags: 'Observation shape tags', corners: 'Corner IEEE prefixes',
};

const percent = (n: number) => n.toFixed(1) + '%';
const share = (m: Measurement) => 100 * m.fit / m.count;
const median = (pair: readonly Measurement[]) => pair.map(x => x.median).join(' / ');
const fit = (pair: readonly Measurement[]) => pair.map(x => percent(share(x))).join(' / ');
const fitCount = (pair: readonly Measurement[]) => pair.map(x => x.fit + '/' + x.count).join(' / ');
const total = (pair: readonly Measurement[]) => pair.map(x => x.bytes.toLocaleString('en-US')).join(' / ');
const signed = (pair: readonly number[]) => pair.map(x => (x > 0 ? '+' : '') + x).join(' / ');
const range = (values: number[], fmt: (x: number) => string = String) => {
  const lo = fmt(Math.min(...values)), hi = fmt(Math.max(...values));
  return lo === hi ? lo : lo + ' to ' + hi;
};

type Table = {columns: string[]; rows: string[][]};
type Section = {title: string; paragraphs: string[]; table?: Table};

function markdown(table: Table) {
  const row = (cells: string[]) => '| ' + cells.join(' | ') + ' |';
  return [row(table.columns), row(table.columns.map(() => '---')), ...table.rows.map(row)].join('\n');
}

const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

function html(table: Table) {
  const row = (cells: string[]) => '<tr>' + cells.map((s, i) =>
    i === 0 ? '<th scope="row">' + escape(s) + '</th>' : '<td>' + escape(s) + '</td>').join('') + '</tr>';
  return '<div class="scroll"><table class="plain"><thead><tr>' + table.columns.map(s => '<th scope="col">' + escape(s) + '</th>').join('') +
    '</tr></thead><tbody>' + table.rows.map(row).join('') + '</tbody></table></div>';
}

export function writeImprovements(r: Results) {
  const {original, hand, unseen} = r.comparisons;
  const data = original.summaries;
  const obs = (name: string) => data[name].observation;
  const describe = (name: string) => median(obs(name)) + ' B and ' + fit(obs(name)) + ' fit in 51 B';
  const maxAccuracy: Accuracy = {};
  for (const run of [original, hand, ...unseen]) {
    for (const [key, value] of Object.entries(run.accuracy[boundedName])) {
      const field = key as keyof Accuracy;
      maxAccuracy[field] = Math.max(maxAccuracy[field] ?? 0, value);
    }
  }
  const peak = (key: keyof Accuracy) => (maxAccuracy[key] ?? 0).toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
  const extraRounds = original.rounds + hand.rounds + unseen.reduce((sum, s) => sum + s.rounds, 0);
  const sections: Section[] = [
    {
      title: 'Original eval seed',
      paragraphs: [
        'Each pair shows standalone / shared IDs. Shared IDs use the existing optimistic per-record set of 8-bit aliases. Sizes count the layout header and byte padding. Transport headers, framing, retries and alias setup are outside the measurements.',
        'The original generated set has 300 records per type. The median is the upper middle sample.',
      ],
      table: {
        columns: ['Method', 'Observation median (B)', 'Fit in 51 B', 'Fit count'],
        rows: names.map(name => [name, median(obs(name)), fit(obs(name)), fitCount(obs(name))]),
      },
    },
    {
      title: 'Observation shape medians (B)',
      paragraphs: ['Each shape uses its own records from the original generated set.'],
      table: {
        columns: ['Shape', ...short],
        rows: shapes.map(shape => [shape, ...names.map(name => median(data[name][shape]))]),
      },
    },
    {
      title: 'Other record medians that change (B)',
      paragraphs: ['These medians use the same original generated set. Both combined profiles are lossless for these records.'],
      table: {
        columns: ['Record', ...short],
        rows: r.recordTypes.filter(t => t !== 'observation' && names.some(name => median(data[name][t]) !== median(data[baseline][t])))
          .map(t => [t, ...names.map(name => median(data[name][t]))]),
      },
    },
    {
      title: 'Additional unseen seeds',
      paragraphs: [
        'Each of the four independent draws uses 300 generated records per type. The generator and its distributions are shared across draws, so this measures stability across seeds.',
        'Base seeds are ' + unseen.map(run => run.seed).join(', ') + '. Each record type adds its zero-based schema index to the base seed.',
      ],
      table: {
        columns: ['Method', 'Observation median range (B)', 'Observation 51 B fit range'],
        rows: names.map(name => {
          const samples = unseen.map(run => run.summaries[name].observation);
          return [name, [0, 1].map(i => range(samples.map(s => s[i].median))).join(' / '),
            [0, 1].map(i => range(samples.map(s => share(s[i])), percent)).join(' / ')];
        }),
      },
    },
    {
      title: 'Hand-written results',
      paragraphs: ['The 25 examples include six Observations. The full report gives sizes for every example.'],
      table: {
        columns: ['Method', 'Observation median (B)', 'Observations in 51 B', 'All 25 median (B)', 'All 25 in 51 B', 'All 25 total (B)'],
        rows: names.map(name => {
          const {observation, all} = hand.summaries[name];
          return [name, median(observation), fitCount(observation), median(all), fitCount(all), total(all)];
        }),
      },
    },
    {
      title: 'Hand-written Observation sizes (B)',
      paragraphs: [],
      table: {
        columns: ['Example', ...short],
        rows: r.examples.flatMap((e, i) => e.source === 'hand' && e.type === 'observation' ? [
          [e.name, ...names.map(method => r.rows.filter(row => row.example === i && row.method === method).map(row => row.bytes).join(' / '))],
        ] : []),
      },
    },
    {
      title: 'Contribution of tuning',
      paragraphs: [
        'The general-rules profiles use Astra’s existing native units and offsets, Sol’s 36-bit clock and UUIDv4 encoding, and the implicit decimal prefix and high bit. Their constants and feature choices are fixed independently of the training run.',
        'Removing only the fitted tables from the selected Observation layouts keeps their structural choices and strips decimal scales, fit grids, literals, exponent windows, Rice centres and Huffman codes. Both comparisons use the original eval seed.',
      ],
      table: {
        columns: ['Layout', 'Median (B)', 'Fit in 51 B', 'Total across 300 (B)'],
        rows: (['exact', 'bounded'] as const).flatMap(fidelity => {
          const name = fidelity === 'exact' ? exactName : boundedName;
          const general = fidelity === 'exact' ? generalExact : generalBounded;
          const removed = r.probes.observationWithoutTables[fidelity];
          if (!removed) throw new Error('missing table ablation');
          return [[name, median(obs(name)), fit(obs(name)), total(obs(name))],
            [general, median(obs(general)), fit(obs(general)), total(obs(general))],
            [name + ' with fitted tables removed', median(removed), fit(removed), total(removed)]];
        }),
      },
    },
    {
      title: 'Sol ideas tested on Astra',
      paragraphs: [
        'Positive numbers are padded bytes saved over 300 records in each mode. The first column of numbers adds the idea alone to Astra. The final two measure removing a kept feature from the chosen layout or swapping in a rejected feature. Marginal savings overlap.',
        'Layout selection uses only training seeds. Tiny gains can reverse on the eval seed because the packet is padded to a whole byte. For non-Observation records, both combined methods use the same exact layout.',
        'The 35-bit clock covers roughly 398 days from 2026-01-01. Older and newer timestamps use the full exact 49-bit escape. The training corpus draws all generated timestamps from 2026, so these results describe the compact window.',
        'The fixed-grid trial can replace Astra’s native scale or offer it alongside a fitted scale under the same selector. A kind keeps the native grid where fitted alternatives fail to pay for their selector bits.',
        'Astra’s corner offsets won in both modes. Exact corners use native integer offsets or binary64 XOR offsets from the first vertex. Bounded corners apply the same offsets after rounding, with a full-precision escape when rounding would merge vertices.',
      ],
      table: {
        columns: ['Record / layout', 'Idea', 'Decision', 'Alone vs Astra, train (B)', 'Marginal, train (B)', 'Marginal, eval (B)'],
        rows: r.probes.trials.flatMap(({type, fidelity, measured}) => measured.map(m => [
          type + ' ' + fidelity, ideas[m.idea] + (['epoch', 'corners'].includes(m.idea) ? ' (' + m.choice + ')' : ''),
          m.kept ? 'Kept' : 'Skipped', signed(m.astraSaved), signed(m.trainingSaved), signed(m.evalSaved),
        ])),
      },
    },
    {
      title: 'Accuracy and independent decoding',
      paragraphs: [
        'Exact layouts preserve every field. Bounded layouts change only supported Observation measurements, area corners and confidence. Each positive error bound stays at or above the input and at or below 1.20× the input. The verified centre shift is at most 1/16 of the decoded scalar bound, circle radius or smaller ellipse axis. That is at most 7.5% of the original bound. Azimuth distance is circular, ellipse orientation stays exact, and the reconstructed interval, circle or ellipse contains the original.',
        'The area policy caps vertex shift at 0.08 m and confidence shift at 0.005. It preserves vertex order and uses the original coordinates when rounding would merge vertices. The rounding policy promises a vertex displacement limit. A rounded area can have a different boundary.',
        'Across the six measured sets, worst shifts were ' + peak('horizontalMetres') + ' m horizontal (conservative), ' +
          peak('altitudeMetres') + ' m altitude, ' + peak('rangeMetres') + ' m range, ' + peak('azimuthDegrees') +
          '° azimuth, ' + peak('elevationDegrees') + '° elevation, ' + peak('cornerMetres') + ' m at a vertex and ' +
          peak('confidence') + ' confidence. The largest bound factor observed was ' + peak('boundFactor') + '×.',
        'Each record identifies its layout in its header. Standalone decoding needs the record bytes and the same frozen codec version. Free text uses the existing UTF-8 encoding with the UTF-16 escape. All corner references stay within one record. The bounded tier would require owner approval before it could become authoritative for existing Observations.',
      ],
    },
    {
      title: 'Reproduction',
      paragraphs: [
        'Use Node 24 and zstd. Run npm ci and npm run eval from prototypes/fieldlink-codec-combined. The comparison reads the sibling baseline and Sol codec sources. The corpus file is byte-identical to the Astra and Sol copies.',
        'Run npm run train to regenerate fitted.json. Fitting reads only seeds ' + trainingSeed + ' to ' + (trainingSeed + r.recordTypes.length - 1) +
          '. The evaluator reproduces the file byte for byte and scores the frozen tables on seeds ' + evalSeed + ' to ' + (evalSeed + r.recordTypes.length - 1) + ', the additional seeds and the hand-written records.',
        'The evaluator passed ' + r.rows.length.toLocaleString('en-US') + ' primary round trips across ' + r.methods.length +
          ' methods, ' + extraRounds.toLocaleString('en-US') + ' focused round trips, ' + r.probes.rounds.toLocaleString('en-US') +
          ' ablation round trips and ' + (r.edgeChecks.astra + r.edgeChecks.sol + r.edgeChecks.combined + r.edgeChecks.fuzz).toLocaleString('en-US') +
          ' edge and fuzz round trips. It also checked ' + r.edgeChecks.compatibility + ' rejections of combined headers by the older decoder.',
      ],
    },
  ];

  const intro = [
    'Atlas combined exact reaches ' + describe(exactName) + '. Atlas combined bounded reaches ' + describe(boundedName) + '.',
    'The Atlas exact baseline gives ' + describe(baseline) + '.',
  ];
  const md = ['# Combined Fieldlink codec prototype', ...intro, ...sections.flatMap(s => [
    '## ' + s.title, ...s.paragraphs, ...(s.table ? [markdown(s.table)] : []),
  ]), '[Full HTML report](report.html)'].join('\n\n') + '\n';
  writeFileSync(new URL('./IMPROVEMENTS.md', import.meta.url), md);
  return intro.map(p => '<p><strong>' + escape(p) + '</strong></p>').join('\n') +
    sections.filter(s => s.title !== 'Hand-written Observation sizes (B)').map(s => {
      const inner = s.paragraphs.map(p => '<p>' + escape(p) + '</p>').join('\n') + (s.table ? html(s.table) : '');
      return s.title === 'Sol ideas tested on Astra'
        ? '<details><summary>' + escape(s.title) + '</summary>' + inner + '</details>'
        : '<h2>' + escape(s.title) + '</h2>' + inner;
    }).join('\n');
}
