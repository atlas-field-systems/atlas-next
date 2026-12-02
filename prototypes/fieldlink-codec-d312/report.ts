// PROTOTYPE, throwaway (issue #110). Turns results into one static report.html.
import { writeFileSync } from 'node:fs';
import { encode } from './atlas-codec.ts';
import type { RecordType, NumKind } from './schema.ts';
import { findings } from './findings.ts';

import type { Results } from './eval.ts';
import { nextReport } from './next-report.ts';
import { tailReport } from './tail-report.ts';
type Row = Results['rows'][number];

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const quantile = (a: number[], p: number) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, p === 0.5 ? Math.floor(p * s.length) : Math.ceil(p * s.length) - 1)]; };
const packet = 51;
const tone = (b: number) => (b <= packet ? 'fit' : b <= 2 * packet ? 'two' : 'many');

export function writeReport(r: Results) {
  const idx = new Map<string, Row>();
  for (const row of r.rows) idx.set(`${row.example}|${row.method}|${row.context}`, row);
  const generated = (t: RecordType) => r.examples.map((e, i) => [e, i] as const).filter(([e]) => e.type === t && e.source === 'generated').map(([, i]) => i);
  const stats = (t: RecordType, method: string, context: boolean) => {
    const b = generated(t).map(i => idx.get(`${i}|${method}|${context}`)!.bytes);
    return { median: quantile(b, 0.5), p95: quantile(b, 0.95), max: Math.max(...b), fit: b.filter(x => x <= packet).length / b.length };
  };
  const total = r.rows.length, failed = r.rows.filter(x => !x.ok).length;

  const matrix = (context: boolean) => `
    <table class="matrix" data-context="${context}">
      <thead><tr><th>Record</th>${r.methods.map(m => `<th class="${m.family}"><span>${esc(m.name)}</span></th>`).join('')}</tr></thead>
      <tbody>${r.recordTypes.map(t => `<tr><th>${t}</th>${r.methods.map(m => {
        const s = stats(t, m.name, context);
        return `<td class="${tone(s.median)}" title="${esc(m.name)}, ${t}: median ${s.median} B, p95 ${s.p95} B, max ${s.max} B, ${Math.round(s.fit * 100)}% fit in ${packet} B">${s.median}<small>${s.max}</small></td>`;
      }).join('')}</tr>`).join('')}</tbody>
    </table>`;

  // Observation bars: median bar, line to p95, tick at max.
  const bars = (context: boolean) => {
    const data = r.methods.map(m => ({ m, ...stats('observation', m.name, context) }));
    const scale = Math.max(...data.map(d => d.max));
    const w = 760, rowH = 22, left = 190;
    const x = (v: number) => left + (v / scale) * (w - left - 140);
    return `<svg viewBox="0 0 ${w} ${data.length * rowH + 30}" class="bars" data-context="${context}" role="img" aria-label="Observation bytes per method">
      <line x1="${x(packet)}" x2="${x(packet)}" y1="0" y2="${data.length * rowH}" class="marker"/>
      <text x="${x(packet) + 4}" y="${data.length * rowH + 14}" class="marker-label">${packet} B, one packet</text>
      ${data.map((d, i) => `<g transform="translate(0 ${i * rowH})">
        <text x="${left - 8}" y="15" text-anchor="end" class="label">${esc(d.m.name)}</text>
        <rect x="${left}" y="5" width="${x(d.median) - left}" height="12" class="bar ${d.m.family}"/>
        <line x1="${x(d.median)}" x2="${x(d.p95)}" y1="11" y2="11" class="whisker"/>
        <line x1="${x(d.max)}" x2="${x(d.max)}" y1="6" y2="16" class="whisker"/>
        <text x="${x(d.max) + 5}" y="15" class="value">${d.median} / ${d.p95} / ${d.max}</text></g>`).join('')}
      <text x="${left}" y="${data.length * rowH + 28}" class="axis">median / p95 / max bytes over ${r.perType} generated Observations</text>
    </svg>`;
  };

  // Where Observation bytes go, Atlas exact standalone.
  const groups: Record<string, number> = {};
  const obs = generated('observation');
  for (const i of obs) for (const s of encode('observation', r.examples[i].record, { mode: 'exact' }).spans) {
    const k = s.path.replace(/\[\d+\]/g, '').replace(/^measurement\.(observer\.)?/, '').split('.')[0] || 'shape tag';
    const g = ['latitude', 'longitude', 'corners', 'horizontalError', 'altitude', 'azimuth', 'elevation', 'range', 'altitudeBand'].includes(k) ? 'geometry numbers'
      : ['description'].includes(k) ? 'description (free text)' : ['threadId', 'objectId'].includes(k) ? 'IDs (threadId, objectId)'
      : k === 'observedAt' ? 'observedAt (49-bit time)' : k === 'confidence' ? 'confidence' : 'header, tags, enums, presence';
    groups[g] = (groups[g] ?? 0) + s.bits;
  }
  const groupTotal = Object.values(groups).reduce((a, b) => a + b);
  const where = Object.entries(groups).sort((a, b) => b[1] - a[1]).map(([g, bits]) =>
    `<tr><th>${g}</th><td>${(bits / 8 / obs.length).toFixed(1)} B</td><td style="width:340px"><span class="meter" style="width:${(100 * bits / groupTotal).toFixed(1)}%"></span> ${(100 * bits / groupTotal).toFixed(0)}%</td></tr>`).join('');

  const kinds: [NumKind, string, string][] = [
    ['lat', 'latitude', 'm'], ['lon', 'longitude', 'm'], ['metres', 'altitude, range', 'm'], ['angle360', 'heading, azimuth, bearing', 'deg'],
    ['angle90', 'elevation', 'deg'], ['fov', 'field of view', 'deg'], ['percent', 'battery', '%'], ['unit', 'confidence', ''],
    ['hError', 'horizontal error (grows)', 'm'], ['error', 'other metre error (grows)', 'm'], ['angleError', 'angle error (grows)', 'deg'],
  ];
  const fmt = (v: number | undefined) => (v === undefined ? '' : v === 0 ? '0' : v < 0.01 ? v.toExponential(1) : v < 10 ? v.toFixed(3).replace(/\.?0+$/, '') : v.toFixed(1));
  const lossyTable = `<table class="plain"><thead><tr><th>Field</th>${r.tierNames.map(t => `<th>${t}: step</th><th>worst</th>`).join('')}</tr></thead><tbody>
    ${kinds.map(([k, label, unit]) => `<tr><th>${label}</th>${r.tierNames.map((_, t) => `<td>${fmt(r.lossySteps[k][t])}${k === 'lat' || k === 'lon' ? ' deg' : ` ${unit}`}</td><td>${fmt(r.worstByTier[t][k])} ${unit}</td>`).join('')}</tr>`).join('')}
  </tbody></table>`;

  const hand = r.examples.map((e, i) => [e, i] as const).filter(([e]) => e.source === 'hand').map(([e, i]) => {
    const json = idx.get(`${i}|JSON (minified)|false`)!.bytes;
    const sizes = r.methods.map(m => {
      const a = idx.get(`${i}|${m.name}|false`)!.bytes, b = idx.get(`${i}|${m.name}|true`)!.bytes;
      return `<tr><th>${esc(m.name)}</th><td class="${tone(a)}">${a}</td><td class="${tone(b)}">${b}</td><td>${(100 * a / json).toFixed(0)}%</td></tr>`;
    }).join('');
    const spans = (r.breakdowns[i] ?? []).map(s => `<tr><td>${esc(s.path)}</td><td>${s.bits}</td></tr>`).join('');
    return `<details><summary><b>${e.type}</b> ${esc(e.name)} <span class="dim">JSON ${json} B, Atlas exact ${idx.get(`${i}|Atlas exact|false`)!.bytes} B</span></summary>
      <div class="example"><pre>${esc(JSON.stringify(e.record, null, 2))}</pre>
      <table class="plain"><thead><tr><th>Method</th><th>bytes</th><th>context</th><th>of JSON</th></tr></thead><tbody>${sizes}</tbody></table>
      <table class="plain"><thead><tr><th>Atlas exact field</th><th>bits</th></tr></thead><tbody>${spans}</tbody></table></div></details>`;
  }).join('');

  const forms = r.exactForms, formTotal = forms.decimal + forms.float32 + forms.float64;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Fieldlink Codec Eval</title><style>
:root { --bg:#fbfbfa; --fg:#1d1f21; --dim:#6b6f73; --line:#d9dcdf; --fit:#d9f0dc; --two:#f7ecc8; --many:#f6d6d2; --bar:#5b7fa6; --atlas:#2f7d4f; --lossy:#8a6bb0; --marker:#c0392b; }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { --bg:#16181a; --fg:#e4e6e8; --dim:#9aa0a6; --line:#33373b; --fit:#1f3a26; --two:#3d3519; --many:#43231f; --bar:#7d9fc6; --atlas:#57b77c; --lossy:#b39ad6; --marker:#e0675a; } }
:root[data-theme="dark"] { --bg:#16181a; --fg:#e4e6e8; --dim:#9aa0a6; --line:#33373b; --fit:#1f3a26; --two:#3d3519; --many:#43231f; --bar:#7d9fc6; --atlas:#57b77c; --lossy:#b39ad6; --marker:#e0675a; }
body { background:var(--bg); color:var(--fg); font:14px/1.45 system-ui, sans-serif; margin:0 auto; max-width:1180px; padding:20px 16px 60px; }
h1 { font-size:20px; margin:0 0 4px; } h2 { font-size:16px; margin:28px 0 8px; border-bottom:1px solid var(--line); padding-bottom:4px; }
.dim, small { color:var(--dim); } p { margin:6px 0; max-width:900px; } ul { margin:6px 0; padding-left:20px; max-width:900px; } li { margin:3px 0; }
.scroll { overflow-x:auto; } table { border-collapse:collapse; font-variant-numeric:tabular-nums; }
.matrix th, .matrix td { border:1px solid var(--line); padding:3px 5px; text-align:right; }
.matrix thead th { vertical-align:bottom; height:120px; } .matrix thead th span { writing-mode:vertical-rl; transform:rotate(180deg); font-weight:500; }
.matrix tbody th { text-align:left; font-weight:500; } .matrix small { display:block; font-size:10px; }
.fit { background:var(--fit); } .two { background:var(--two); } .many { background:var(--many); }
.plain th, .plain td { border-bottom:1px solid var(--line); padding:3px 8px; text-align:right; } .plain th:first-child, .plain td:first-child { text-align:left; }
.bars { width:100%; max-width:900px; } .bars .label, .bars .value, .bars .axis, .marker-label { font-size:11px; fill:var(--fg); } .bars .axis { fill:var(--dim); }
.bar { fill:var(--bar); } .bar.atlas { fill:var(--atlas); } .bar.lossy { fill:var(--lossy); } .whisker { stroke:var(--fg); stroke-width:1; } .marker { stroke:var(--marker); stroke-dasharray:3 3; } .marker-label { fill:var(--marker); }
.meter { display:inline-block; height:9px; background:var(--atlas); vertical-align:middle; max-width:260px; } .plain td .meter { min-width:2px; }
.toggle { margin:8px 0; } .toggle label { margin-right:14px; }
body:not(.ctx) [data-context="true"], body.ctx [data-context="false"] { display:none; }
details { border-bottom:1px solid var(--line); padding:6px 0; } summary { cursor:pointer; }
.example { display:flex; flex-wrap:wrap; gap:16px; align-items:flex-start; margin-top:8px; } pre { background:color-mix(in srgb, var(--line) 35%, transparent); padding:8px; margin:0; max-width:420px; overflow-x:auto; font-size:12px; }
.legend span { display:inline-block; padding:1px 6px; margin-right:6px; }
.tail-chart { display:grid; gap:12px; max-width:700px; margin:12px 0; }
.tail-chart-row { display:grid; grid-template-columns:65px 1fr 42px; align-items:center; gap:10px; }
.tail-chart-track { position:relative; height:10px; background:var(--line); }
.tail-chart-bar { height:100%; background:var(--bar); } .tail-chart-bar.next { background:var(--atlas); }
.tail-chart-marker { position:absolute; height:120%; top:-10%; border-left:1px dashed var(--marker); }
</style></head><body>
${nextReport(r).html}
${tailReport(r).html}
<h2>Earlier comparison with shared IDs and median sizes</h2>
<p class="dim">PROTOTYPE, throwaway, issue #110. ${r.examples.length} records (${r.examples.filter(e => e.source === 'hand').length} hand-written, ${r.perType} generated per type), ${r.methods.length} methods, standalone and with shared context: ${total.toLocaleString()} round trips, ${failed} failed. Every input and every decoded output passes the Atlas Protocol validator.</p>

<h2>Findings</h2>${findings}

<div class="toggle"><b>IDs:</b> <label><input type="radio" name="ctx" checked onchange="document.body.classList.remove('ctx')"> standalone (full IDs on the wire)</label>
<label><input type="radio" name="ctx" onchange="document.body.classList.add('ctx')"> shared context (every ID already known, sent as an alias)</label></div>

<h2>Observation, every method</h2>${bars(false)}${bars(true)}

<h2>Every record type, median bytes (max underneath)</h2>
<p class="legend"><span class="fit">fits ${packet} B</span><span class="two">up to ${2 * packet} B</span><span class="many">more</span> <span class="dim">Hover a cell for p95 and the share that fits.</span></p>
<div class="scroll">${matrix(false)}${matrix(true)}</div>

<h2>Where an Observation's bytes go (Atlas exact, standalone)</h2>
<table class="plain"><tbody>${where}</tbody></table>

<h2>How exact numbers were stored</h2>
<p>Of ${formTotal.toLocaleString()} numbers in generated records: ${forms.decimal.toLocaleString()} (${(100 * forms.decimal / formTotal).toFixed(0)}%) as a scaled decimal, ${forms.float32} as binary32, ${forms.float64.toLocaleString()} (${(100 * forms.float64 / formTotal).toFixed(0)}%) needed the full binary64. The binary64 ones are values an Asset or Core computed (geolocated detections, map clicks, footprints).</p>

<h2>Original lossy tiers: rounding step and worst change seen</h2>
<p class="dim">Latitude and longitude changes are in metres on the ground. The four original tiers round error fields upward. Their measured worst changes appear below. The new bounded methods separately verify displacement, bound growth and containment for each decoded measurement.</p>
<div class="scroll">${lossyTable}</div>

<h2>Hand-written examples</h2>${hand}

<h2>Method notes</h2>
<ul>
<li><b>No envelope for anyone.</b> Sizes are the record alone. The Atlas codec adds a 1-byte header selecting the record type, encoding and context flag. Experimental layouts use previously unused header values. The #110 research envelope (version, run, session, sequence) would add about 14 B to every method.</li>
<li><b>Atlas fixed</b> is the research layout style: every number as binary64, everything else bit-packed. <b>Atlas exact</b> picks the smallest exact form per number: scaled decimal, binary32 or binary64.</li>
<li><b>Shared context</b> is the best case: every ID in the record is already known to both ends and sent as an 8-bit alias. Comparators get the same aliases (IDs replaced by integers before encoding).</li>
<li><b>Dictionaries</b> (${r.dictionaryBytes} B, zstd --train) were trained on a separately seeded set of the same generated records, so they are optimistic: real traffic would differ more from the training data. Both ends must hold the same dictionary.</li>
<li><b>Protocol Buffers</b> uses a .proto generated from the same schema: uint32 enums, sint64 milliseconds, oneof unions, proto3 optional for presence. A careful hand-written .proto, not a naive one.</li>
<li><b>gzip, deflate, brotli, zstd</b> compress minified JSON one record at a time. gzip and zstd frames carry fixed headers, which is why they lose on tiny records.</li>
<li>Generated at ${r.generatedAt}. Rerun with <code>npm run eval</code> in <code>prototypes/fieldlink-codec-tail</code>.</li>
</ul>
</body></html>`;
  writeFileSync(new URL('./report.html', import.meta.url), html);
}
