// One model per process keeps its RAM and steady-state timing attributable.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { validate } from '../../protocol/index.ts';
import { Reader, Writer } from './bits.ts';
import type { Example } from './corpus.ts';
import { issueProposedIds, matchesShape, shapes } from './d312-study.ts';
import { freshText, makeEvaluationCorpus } from './realistic-corpus.ts';
import type { RecordType } from './schema.ts';
import { isTableName, settings, staticCodec, StaticTable } from './static-textbig.ts';
import { sizeStats } from './tail-study.ts';
import { readStaticText, tableCosts, writeStaticText, type TextCodec, type TextMode } from './text-codec.ts';
import { roundedProfile, textbigRecords } from './textbig-records.ts';
import { verifyProfile, type Accuracy } from './verify.ts';

const packet = 51;
const previousText = 'wide-words-128';
const utf8 = new TextEncoder();
const types = ['observation', 'task', 'taskQueue', 'taskStateReport'] satisfies RecordType[];
const previousCounter = textbigRecords(previousText, 'counter');
type Fields = Record<string, unknown>;
type Prepared = ReturnType<typeof issueProposedIds>;

function measureText(mode: TextMode, notes: string[]) {
  let rawBytes = 0, codedBytes = 0;
  const encode = (note: string) => {
    const writer = new Writer();
    writeStaticText(writer, mode, note, true);
    return writer.done();
  };
  const wires = notes.map(note => {
    const wire = encode(note);
    rawBytes += utf8.encode(note).length;
    codedBytes += wire.length;
    return wire;
  });
  for (const [i, wire] of wires.entries()) assert.equal(readStaticText(new Reader(wire), mode, true), notes[i]);
  return {rawBytes, codedBytes, count: notes.length};
}

function timeText(mode: TextMode, notes: string[]) {
  const encode = () => notes.map(note => {
    const writer = new Writer();
    writeStaticText(writer, mode, note, true);
    return writer.done();
  });
  const decode = (wires: Uint8Array[]) => wires.map(wire => readStaticText(new Reader(wire), mode, true));
  const results = [];
  for (let run = 0; run < 7; run++) {
    const start = performance.now();
    const cpuStart = process.cpuUsage();
    const wires = encode();
    const cpuMiddle = process.cpuUsage();
    const middle = performance.now();
    const back = decode(wires);
    const cpuStop = process.cpuUsage();
    const stop = performance.now();
    assert.deepEqual(back, notes);
    if (run >= 2) results.push({
      encodeUs: (middle - start) * 1000 / notes.length,
      decodeUs: (stop - middle) * 1000 / notes.length,
      encodeCpuUs: (cpuMiddle.user + cpuMiddle.system - cpuStart.user - cpuStart.system) / notes.length,
      decodeCpuUs: (cpuStop.user + cpuStop.system - cpuMiddle.user - cpuMiddle.system) / notes.length,
    });
  }
  return results;
}

function checkEdges(mode: TextMode, codec: ReturnType<typeof textbigRecords>, checkText: boolean) {
  let checks = 0;
  if (checkText) {
    const allBytes = Uint8Array.from({length: 256}, (_, i) => i);
    if (typeof mode === 'object') {
      const wire = mode.encode(allBytes).done();
      assert.deepEqual(mode.decode(new Reader(wire), wire.length), allBytes);
      checks++;
    }
    const mixed = 'GPS 5\0\r\nNaïve\uFEFF\u0001; \u200f温度 −3 °C 🧭e\u0301\ud800 middle \udfff.';
    for (const note of ['', 'A', mixed, mixed.repeat(1000), 'a'.repeat(30_000)]) {
      const writer = new Writer();
      writer.uint(5, 3);
      writeStaticText(writer, mode, note, true);
      const reader = new Reader(writer.done());
      assert.equal(reader.uint(3), 5);
      assert.equal(readStaticText(reader, mode, true), note);
      assert.equal(reader.pos, reader.bytes.length * 8);
      checks++;
    }
  }
  const corners = [
    {latitude: 42.00000049, longitude: -73.00000049},
    {latitude: 42.00012349, longitude: -73.00000049},
    {latitude: 42.00012349, longitude: -73.00021349},
  ];
  for (const collapse of [false, true]) {
    const ring = collapse ? [corners[0], {latitude: 42.00000048, longitude: -73.00000048}, corners[2]] : corners;
    const observation = {
      observedAt: '2026-11-30T09:12:45.000Z', sensor: 'camera', detectedKind: 'unknown',
      measurement: {type: 'area', corners: ring}, description: 'Surface check 漢字',
    };
    const wire = codec.encode('observation', observation);
    const back = codec.decode(wire.bytes);
    assert.equal(back.type, 'observation');
    assert.deepEqual(validate('observation', back.record), []);
    verifyProfile('observation', observation, back.record, roundedProfile);
    assert.ok(typeof back.record === 'object' && back.record !== null && 'measurement' in back.record);
    assert.deepEqual(back.record.measurement, {type: 'area', corners: collapse ? ring : [
      {latitude: 42, longitude: -73},
      {latitude: 42.000123, longitude: -73},
      {latitude: 42.000123, longitude: -73.000213},
    ]});
    checks++;
  }
  return checks;
}

function limits(examples: Example[], prepared: Prepared, codec: ReturnType<typeof textbigRecords>) {
  const notes = [...new Set(examples
    .filter(example => example.type === 'observation' && example.source === 'generated')
    .flatMap(example => recordText(example.record)))].map(text => Array.from(text))
    .sort((a, b) => b.length - a.length).slice(0, 5);
  assert.equal(notes.length, 5);
  const candidates = examples.flatMap((example, i) => {
    if (example.type !== 'observation' || example.source !== 'generated') return [];
    const {input, makerId} = prepared.records[i];
    const {description, ...bare} = input;
    const bytes = previousCounter.encode('observation', bare, makerId).bytes.length;
    return [{input, makerId, bytes, name: example.name}];
  });
  return shapes.map(shape => {
    const group = candidates.filter(({input}) => matchesShape(input, shape)).sort((a, b) => a.bytes - b.bytes);
    const {input, makerId, bytes, name} = group[Math.floor(group.length / 2)];
    const fits = notes.map(chars => {
      for (let size = 0; size <= chars.length; size++) {
        const probe = {...input, description: chars.slice(0, size).join('')};
        if (codec.encode('observation', probe, makerId).bytes.length > packet) return {count: size - 1, truncated: false};
      }
      return {count: chars.length, truncated: true};
    }).sort((a, b) => a.count - b.count);
    return {shape, fixture: name, bare: bytes, bareOversized: group.filter(item => item.bytes > packet).length,
      sampleCount: group.length, fits};
  });
}

function recordText(record: unknown) {
  if (typeof record !== 'object' || record === null) return [];
  if ('description' in record && typeof record.description === 'string') return [record.description];
  if ('reason' in record && typeof record.reason === 'string') return [record.reason];
  return [];
}

function encoding() {
  const selectedTable = process.argv[2];
  const settingName = process.argv[3];
  const pair = selectedTable === 'pair';
  const setting = settings.find(candidate => candidate.name === settingName);
  if (selectedTable !== 'masc' && !pair && (!setting || !isTableName(selectedTable))) {
    throw new Error('Expected masc, pair, or a model file name with a frozen prediction setting');
  }
  const table = isTableName(selectedTable) ? new StaticTable(selectedTable) : undefined;
  const mode: TextCodec | typeof previousText = table && setting ? staticCodec(table, setting) : previousText;
  const codec = textbigRecords(mode, pair ? 'pair' : 'counter');
  return {pair, table, mode, codec};
}

function measure() {
  const {pair, table, mode, codec} = encoding();
  const peakBefore = process.resourceUsage().maxRSS;
  const edgeChecks = checkEdges(mode, codec, !pair);
  const examples = makeEvaluationCorpus();
  const prepared = issueProposedIds(examples);
  const accuracy: Accuracy = {};
  const sizes = new Map<RecordType, number[]>();
  const failures: string[] = [];
  for (const [index, example] of examples.entries()) {
    const {input, makerId} = prepared.records[index];
    const impliedMaker = pair ? undefined : makerId;
    try {
      const wire = codec.encode(example.type, input, impliedMaker);
      assert.equal(wire.spans.reduce((sum, span) => sum + span.bits, 0), wire.bits);
      const back = codec.decode(wire.bytes, impliedMaker);
      assert.equal(back.type, example.type);
      const profile = example.type === 'observation' ? roundedProfile : {name: 'exact'};
      verifyProfile(example.type, input, back.record, profile, accuracy);
      const legacy = prepared.restore(back.record as Fields);
      assert.deepEqual(validate(example.type, legacy), []);
      verifyProfile(example.type, example.record, legacy, profile);
      const group = sizes.get(example.type) ?? [];
      group.push(wire.bytes.length);
      sizes.set(example.type, group);
    } catch (error) {
      failures.push(example.name + ': ' + String(error));
    }
  }
  const all = [...sizes.values()].flat();
  const text = pair ? undefined : {
    heldOut: measureText(mode, readFileSync(new URL('./held-out.txt', import.meta.url), 'utf8').split(/\r?\n/)
      .filter(line => line && line !== '[description]' && line !== '[reason]')),
    corpus: measureText(mode, examples.flatMap(example => recordText(example.record))),
  };
  const timingNotes = pair ? [] : ['wiki', 'noaa'].flatMap(source => readFileSync(
    new URL('./.models/' + source + '-validation.txt', import.meta.url), 'utf8').trimEnd().split('\n'));
  const timings = pair ? [] : timeText(mode, timingNotes);
  const textLimits = pair ? [] : limits(examples, prepared, codec);
  return {
    modelBytes: table?.view.byteLength ?? tableCosts[previousText],
    text, timings, timingNotes: timingNotes.length, rssMiB: process.resourceUsage().maxRSS / 1024,
    rssAfterLoadMiB: peakBefore / 1024, freshText, edgeChecks, accuracy, failures, roundTrips: examples.length,
    sizes: [...types.map(type => ({type, ...sizeStats(sizes.get(type) ?? [])})), {type: 'all', ...sizeStats(all)}],
    excessPackets: all.reduce((sum, bytes) => sum + Math.ceil(bytes / packet) - 1, 0),
    textLimits,
  };
}

if (process.argv.includes('--capacity-only')) {
  const {codec} = encoding();
  const examples = makeEvaluationCorpus();
  console.log(JSON.stringify(limits(examples, issueProposedIds(examples), codec)));
} else {
  console.log(JSON.stringify(measure()));
}
export type TextbigMeasurement = ReturnType<typeof measure>;
