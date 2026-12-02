import assert from 'node:assert/strict';
import { validate } from '../../protocol/index.ts';
import { decode } from './atlas-codec.ts';
import type { Example } from './corpus.ts';
import { d312Profile, decodeProposed, encodeProposed, proposedMethods, proposedName, type ThreadId } from './d312-codec.ts';
import { queueSensitivity } from './next-study.ts';
import { longestNotesForSensor } from './realistic-corpus.ts';
import { changeIds } from './tail-study.ts';
import { verifyProfile, type Accuracy } from './verify.ts';

type Fields = Record<string, unknown>;
const makers = 24;
const firstCounters = [0, 120, 500, 16_380];

export function issueProposedIds(examples: Example[]) {
  const coreIds = new Map<string, number>();
  const coreOriginals: string[] = [];
  const threads = Array.from({length: makers}, (_, makerId) => ({
    byLabel: new Map<string, number>(),
    byCounter: new Map<number, string>(),
    next: firstCounters[makerId % firstCounters.length],
  }));
  let ordinal = 0;
  const records = examples.map(example => {
    const makerId = example.type === 'observation' ? (Math.imul(++ordinal, 2654435761) >>> 0) % makers : undefined;
    const input = changeIds(example.record as Fields, (value, namespace) => {
      assert.ok(typeof value === 'string', 'source ID must be a string');
      if (namespace === 'threadId') {
        assert.ok(makerId !== undefined);
        const maker = threads[makerId];
        const counter = maker.byLabel.get(value) ?? maker.next++;
        maker.byLabel.set(value, counter);
        maker.byCounter.set(counter, value);
        return {makerId, counter} satisfies ThreadId;
      }
      const key = JSON.stringify([namespace, value]);
      const next = coreIds.get(key);
      if (next !== undefined) return next;
      const id = makers + coreOriginals.length;
      coreIds.set(key, id);
      coreOriginals.push(value);
      return id;
    });
    return {input, makerId};
  });
  function restore(record: Fields) {
    return changeIds(record, (value, namespace) => {
      if (namespace !== 'threadId') return coreOriginals[Number(value) - makers];
      const {makerId, counter} = value as ThreadId;
      return threads[makerId]?.byCounter.get(counter);
    });
  }
  const threadCounterWidths = [0, 0, 0];
  for (const {input} of records) {
    if (!input.threadId) continue;
    const {counter} = input.threadId as ThreadId;
    threadCounterWidths[counter < 128 ? 0 : counter < 16_384 ? 1 : 2]++;
  }
  return {records, restore, issued: makers + coreIds.size, threadCounterWidths};
}

function checkEdges() {
  let checks = 0;
  const record = {
    observedAt: '2026-11-30T09:12:45.000Z',
    sensor: 'thermal',
    detectedKind: 'person',
    objectId: 2 ** 32 - 1,
    confidence: 0.613342,
    description: 'Gate T04, 湿地',
    measurement: {
      type: 'point', latitude: 42.000000123, longitude: -73.000000231,
      horizontalError: {type: 'ellipse', semiMajor: 34.4, semiMinor: 4, orientation: 359.9},
    },
  };
  for (const method of proposedMethods) {
    const isCounter = method.threadIds === 'counter';
    const profile = d312Profile(method.fidelity);
    const noThread = encodeProposed('observation', record, method);
    assert.throws(() => decode(noThread.bytes), /unknown Atlas layout/);
    verifyProfile('observation', record, decodeProposed(noThread.bytes).record, profile);
    checks += 2;
    for (const counter of [0, 127, 128, 16_383, 16_384, 2 ** 28, 2 ** 32 - 1]) {
      for (const makerId of [1, 128, 2 ** 32 - 1]) {
        const observation = {...record, threadId: {makerId, counter}};
        const wire = encodeProposed('observation', observation, method, isCounter ? makerId : undefined);
        const decoded = decodeProposed(wire.bytes, isCounter ? makerId : undefined);
        assert.equal(decoded.type, 'observation');
        verifyProfile('observation', observation, decoded.record, profile);
        const back = decoded.record as typeof observation;
        assert.equal(back.measurement.horizontalError.orientation, method.fidelity === 'bounded' ? 0 : 359.9);
        checks++;
        if (isCounter) {
          assert.throws(() => decodeProposed(wire.bytes), /ID outside issuance range/);
          assert.throws(() => encodeProposed('observation', observation, method, makerId - 1), /maker differs/);
          checks += 2;
        }
      }
    }
    for (const [makerId, counter] of [[-1, 2], [1, 2 ** 32], [1, 1.5]]) {
      assert.throws(() => encodeProposed('observation', {...record, threadId: {makerId, counter}}, method, makerId), /ID outside issuance range/);
      checks++;
    }
  }
  // An out-of-contact maker advances its counter locally. A second maker can
  // use the same number without sharing a thread.
  for (const method of proposedMethods) for (const identity of [
    {makerId: 3, counter: 12}, {makerId: 6, counter: 12}, {makerId: 3, counter: 13}, {makerId: 3, counter: 12},
  ]) {
    const wire = encodeProposed('observation', {...record, threadId: identity}, method, identity.makerId);
    assert.deepEqual((decodeProposed(wire.bytes, identity.makerId).record as Fields).threadId, identity);
    checks++;
  }
  return checks;
}

export const shapes = ['point circle', 'point ellipse', 'bearing', 'bearing-range', 'range', 'area', 'area on 5-decimal grid', 'area off grid'];
function shapeOf(record: Fields) {
  const measurement = record.measurement as Fields;
  if (measurement.type !== 'point') return String(measurement.type);
  return 'point ' + String((measurement.horizontalError as Fields).type);
}

export function matchesShape(record: Fields, shape: string) {
  const base = shapeOf(record);
  if (base === shape) return true;
  if (base !== 'area') return false;
  const {corners} = record.measurement as {corners: {latitude: number; longitude: number}[]};
  const onGrid = corners.every(({latitude, longitude}) =>
    [latitude, longitude].every(v => Object.is(Math.round(v * 1e5) / 1e5, v)));
  return shape === (onGrid ? 'area on 5-decimal grid' : 'area off grid');
}

function measureTextLimits(examples: Example[], records: ReturnType<typeof issueProposedIds>['records']) {
  const observations = examples.flatMap((e, index) => e.type === 'observation' && e.source === 'generated'
    ? [{...records[index], name: e.name}] : []);
  return shapes.flatMap(shape => {
    const group = observations.filter(observation => matchesShape(observation.input, shape));
    const references = proposedMethods.filter(method => method.threadIds === 'pair');
    return references.flatMap(reference => {
      const formatted = group.map(observation => ({...observation,
        empty: encodeProposed('observation', {...observation.input, description: ''}, reference, observation.makerId).bits,
      })).sort((a, b) => a.empty - b.empty);
      const typical = formatted[Math.floor(formatted.length / 2)];
      const notes = longestNotesForSensor(typical.input.sensor);
      assert.equal(notes.length, 5);
      return proposedMethods.filter(method => method.fidelity === reference.fidelity).map(method => {
        const {description, ...bare} = typical.input;
        const limits = notes.map(({kind, text}) => {
          const chars = Array.from(text);
          for (let size = 0; size <= chars.length; size++) {
            const probe = {...typical.input, detectedKind: kind, description: chars.slice(0, size).join('')};
            if (encodeProposed('observation', probe, method, typical.makerId).bytes.length > 51) {
              return {fit: size - 1, firstMiss: size};
            }
          }
          return {fit: chars.length, firstMiss: null};
        }).sort((a, b) => a.fit - b.fit);
        const bareOversized = group.filter(({input, makerId}) => {
          const {description, ...fields} = input;
          return encodeProposed('observation', fields, method, makerId).bytes.length > 51;
        }).length;
        return {shape, method: proposedName(method), fixture: typical.name, sensor: String(typical.input.sensor),
          bare: encodeProposed('observation', bare, method, typical.makerId).bytes.length, sampleCount: group.length,
          bareOversized, limits};
      });
    });
  });
}

export function runD312Study(examples: Example[]) {
  const edgeChecks = checkEdges();
  const {records, restore, issued, threadCounterWidths} = issueProposedIds(examples);
  const accuracy: Accuracy = {};
  const rows = [];
  for (const method of proposedMethods) for (const [example, sample] of examples.entries()) {
    const name = proposedName(method);
    const {input, makerId} = records[example];
    const impliedMaker = method.threadIds === 'counter' ? makerId : undefined;
    const profile = sample.type === 'observation' ? d312Profile(method.fidelity) : {name: 'exact'};
    try {
      const wire = encodeProposed(sample.type, input, method, impliedMaker);
      assert.equal(wire.spans.reduce((sum, span) => sum + span.bits, 0), wire.bits);
      const back = decodeProposed(wire.bytes, impliedMaker);
      assert.equal(back.type, sample.type);
      verifyProfile(sample.type, input, back.record, profile, accuracy);
      const legacy = restore(back.record as Fields);
      assert.deepEqual(validate(sample.type, legacy), []);
      verifyProfile(sample.type, sample.record, legacy, profile);
      rows.push({example, method: name, context: false, bytes: wire.bytes.length, ok: true});
    } catch (error) {
      rows.push({example, method: name, context: false, bytes: NaN, ok: false, problem: String(error)});
    }
  }
  return {rows, edgeChecks, accuracy, makers, firstCounters, issued, threadCounterWidths,
    queueSensitivity: queueSensitivity(examples, records.map(r => r.input), issued),
    textLimits: measureTextLimits(examples, records)};
}
