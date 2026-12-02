import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generate, handWritten, type Example } from './corpus.ts';
import { recordTypes } from './schema.ts';

type Fields = Record<string, unknown>;

function readGroups(file: string) {
  let group = '';
  const lines = readFileSync(new URL(file, import.meta.url), 'utf8').trim().split(/\r?\n/);
  return lines.flatMap(line => {
    if (line.startsWith('[') && line.endsWith(']')) {
      group = line.slice(1, -1);
      return [];
    }
    return line ? [{group, text: line}] : [];
  });
}

// Deterministic permutation. Text assignment cannot consume geometry or ID draws.
function shuffled<T>(items: readonly T[], seed: number) {
  let state = seed;
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = state % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const sensorsByShape = new Map([
  ['point', ['camera', 'thermal', 'radar', 'lidar', 'human']],
  ['area', ['camera', 'thermal', 'human']],
  ['bearing', ['rf', 'acoustic', 'camera']],
  ['range', ['rf']],
  ['bearing-range', ['radar', 'lidar', 'camera']],
]);
const descriptions = readGroups('./observation-notes.txt').map(({group, text}) => {
  const [sensor, kind] = group.split(' ');
  return {sensor, kind, text};
});
const reasons = readGroups('./failure-reasons.txt');

export const generatedCounts = {observation: 1250, task: 360, taskStateReport: 360};
export const ordinaryCount = 300;
export function makeEvaluationCorpus() {
  const generated = recordTypes.flatMap((type, i) =>
    generate(type, type in generatedCounts ? generatedCounts[type as keyof typeof generatedCounts] : ordinaryCount,
      1000 + i, {preserveObservationSource: true}));
  const observationSlots = shuffled(generated.flatMap(example => {
    const record = example.record as Fields;
    if (example.type !== 'observation' || !('description' in record)) return [];
    delete record.description;
    const shape = String((record.measurement as Fields).type);
    return [{record, sensors: sensorsByShape.get(shape) ?? []}];
  }), 481);
  assert.ok(new Set(descriptions.map(note => note.text)).size === descriptions.length && descriptions.length >= 300);
  assert.ok(new Set(reasons.map(note => note.text)).size === reasons.length && reasons.length >= 100);

  const availability = (sensor: string) => observationSlots.filter(slot => slot.sensors.includes(sensor)).length;
  const slotsBySensor = new Map(descriptions.map(({sensor}) => [sensor, availability(sensor)]));
  const notes = shuffled(descriptions, 794).sort((a, b) =>
    (slotsBySensor.get(a.sensor) ?? 0) - (slotsBySensor.get(b.sensor) ?? 0));
  for (const {sensor, kind, text} of notes) {
    const matches = observationSlots.filter(slot => slot.sensors.includes(sensor) && !('description' in slot.record));
    const slot = matches.find(({record}) => record.sensor === sensor && record.detectedKind === kind)
      ?? matches.find(({record}) => record.sensor === sensor) ?? matches[0];
    assert.ok(slot, 'no Observation slot for ' + sensor);
    Object.assign(slot.record, {sensor, detectedKind: kind, description: text});
  }

  const failures = shuffled(generated.flatMap(example => {
    const record = example.record as Fields;
    if ((example.type !== 'task' && example.type !== 'taskStateReport') || record.state !== 'failed') return [];
    delete record.reason;
    return [{record, command: (record.command as Fields | undefined)?.name}];
  }), 197);
  const reasonOrder = shuffled(reasons, 515).sort((a, b) => Number(a.group === 'any') - Number(b.group === 'any'));
  for (const {group, text} of reasonOrder) {
    const open = failures.filter(({record}) => !('reason' in record));
    const slot = group === 'any' ? open[0] : open.find(({command}) => command === group)
      ?? open.find(({command}) => command === undefined);
    assert.ok(slot, 'no failed Task slot for ' + group);
    slot.record.reason = text;
  }
  assert.ok(failures.every(({record}) => typeof record.reason === 'string'));
  return [...handWritten, ...generated];
}

export function longestNotesForSensor(sensor: unknown) {
  return descriptions.filter(note => note.sensor === sensor)
    .sort((a, b) => b.text.length - a.text.length).slice(0, 5);
}

export const freshText = {descriptions: descriptions.length, reasons: reasons.length};
