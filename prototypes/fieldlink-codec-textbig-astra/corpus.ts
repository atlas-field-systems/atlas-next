// PROTOTYPE, throwaway (issue #110). Example Fieldlink records: hand-written ones to read,
// and seeded generated ones so medians and worst cases are honest.
//
// Realism assumptions (see report): GPS fixes arrive as MAVLink-style integers, so latitude and
// longitude have 7 decimals, altitude 3 (millimetres) and heading 2 (centidegrees). Anything an
// Asset or Core computes (a geolocated detection, a map click, a camera footprint) is a full
// binary64. People tapping a map give about 5 decimals. IDs minted by Core are UUIDs.
import type { RecordType } from './schema.ts';

export type Example = { type: RecordType; name: string; record: unknown; source: 'hand' | 'generated' };

// Hand-written examples, chosen to cover the typical case and the worst case of each record.
const droneTask = '3f6c2a1e-8b4d-4c0e-9a7f-2d5b8e1c4a90';
const roverTask = 'b81e5d2c-0f3a-4e6b-8c9d-7a1f2e3d4c5b';
const asset = '9c2e4f1a-6b8d-4a3c-b5e7-1d0f2a4c6e8b';
const object = 'e4a1c7d2-3b5f-4e8a-9c0d-6f2b1a3e5d7c';

export const handWritten: Example[] = [
  ['observation', 'Research fixture point (integer coordinates)', {
    observedAt: '2026-11-29T14:03:27.125Z', detectedKind: 'unknown', sensor: 'camera',
    measurement: { type: 'point', latitude: 42, longitude: -73, horizontalError: { type: 'circle', radius: 2 } },
  }],
  ['observation', 'Camera detection, geolocated on board', {
    observedAt: '2026-11-29T14:03:27.125Z', detectedKind: 'vehicle', sensor: 'camera',
    measurement: {
      type: 'point', latitude: 42.65283914729301, longitude: -73.75626201345812,
      horizontalError: { type: 'circle', radius: 6.318442976474762 },
    },
    confidence: Math.fround(0.91), threadId: 'trk-0042',
  }],
  ['observation', 'Thermal person, ellipse error, altitude, all optionals', {
    observedAt: '2026-11-29T22:41:09.502Z', detectedKind: 'person', sensor: 'thermal',
    measurement: {
      type: 'point', latitude: 57.11902837465012, longitude: -4.712093847561234,
      horizontalError: { type: 'ellipse', semiMajor: 14.27384756102938, semiMinor: 5.918273645102938, orientation: 47.38291028374651 },
      altitude: { value: 312.4, error: 8 },
    },
    confidence: 0.72, description: 'one person walking north along the fence line, carrying a bag',
    objectId: object, threadId: '5d1f9b3e-2a4c-4e6d-8f0a-1b3c5d7e9f20',
  }],
  ['observation', 'RF direction finding (bearing)', {
    observedAt: '2026-11-30T09:12:45.000Z', detectedKind: 'rf-emission', sensor: 'rf',
    measurement: {
      type: 'bearing',
      observer: { latitude: 41.9023412, longitude: -93.6110287, horizontalError: { type: 'circle', radius: 2.5 }, altitude: { value: 318.214, error: 5 } },
      azimuth: { value: 231.4, error: 6 },
    },
  }],
  ['observation', 'Drone camera with laser rangefinder (bearing-range)', {
    observedAt: '2026-11-30T09:12:46.250Z', detectedKind: 'vessel', sensor: 'camera',
    measurement: {
      type: 'bearing-range',
      observer: { latitude: -33.6012874, longitude: 150.2931556, horizontalError: { type: 'circle', radius: 1.8 }, altitude: { value: 744.913, error: 3 } },
      azimuth: { value: 87.21, error: 0.5 }, elevation: { value: -12.73, error: 0.5 }, range: { value: 1243.6, error: 1 },
    },
    confidence: 0.88,
  }],
  ['observation', 'Person marks an area on the map', {
    observedAt: '2026-11-30T10:00:00.000Z', detectedKind: 'vehicle', sensor: 'human',
    measurement: {
      type: 'area', corners: [
        { latitude: 42.65301, longitude: -73.75702 }, { latitude: 42.65344, longitude: -73.75581 },
        { latitude: 42.65262, longitude: -73.75533 }, { latitude: 42.65219, longitude: -73.75659 },
      ],
    },
    description: 'two parked trucks behind the barn',
  }],
  ['position', 'Drone GPS fix', { latitude: 42.6528391, longitude: -73.7562620, altitude: 152.437, heading: 271.35 }],
  ['position', 'Computed position (full precision)', { latitude: 42.65283914729301, longitude: -73.75626201345812, altitude: 152.43718290147, heading: 271.3491827364 }],
  ['battery', 'Integer percent', { percent: 76 }],
  ['battery', 'Fractional percent', { percent: 76.4 }],
  ['contact', 'In contact', { inContact: true }],
  ['camera', 'Gimbal camera', { bearing: 271.35, elevation: -35, fovX: 84, fovY: 62.2 }],
  ['camera', 'Zoomed, computed angles', { bearing: 118.29384710293, elevation: -22.10394827, fovX: 8.416293847, fovY: 4.734165289 }],
  ['task', 'Move-to Task from a map click', {
    taskId: droneTask, assetId: asset, state: 'queued',
    command: { name: 'move-to', latitude: 42.65412834019283, longitude: -73.75398102938475, altitude: 120 },
  }],
  ['task', 'Failed Task with reason', {
    taskId: roverTask, assetId: asset, state: 'failed', command: { name: 'return-home' },
    reason: 'battery below return threshold',
  }],
  ['taskQueue', 'Queue of three Tasks', { assetId: asset, queue: [droneTask, roverTask, '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'] }],
  ['taskQueue', 'Empty queue', { assetId: asset, queue: [] }],
  ['command', 'Move-to from a map click', { name: 'move-to', latitude: 42.65412834019283, longitude: -73.75398102938475 }],
  ['command', 'Land', { name: 'land' }],
  ['taskStateReport', 'Running', { taskId: droneTask, state: 'running' }],
  ['taskStateReport', 'Failed with reason', { taskId: droneTask, state: 'failed', reason: 'obstacle in path, could not find a way around' }],
  ['cancel', 'Cancel a Task', { taskId: droneTask }],
  ['registration', 'Quadcopter with camera', { description: {
    type: 'quadcopter', reports: ['position', 'battery', 'setting', 'observation', 'camera'],
    commands: ['return-home', 'takeoff', 'land', 'move-to'], settings: ['pause'],
  } }],
  ['assetDescription', 'Fixed sensor', { type: 'sensor', reports: ['observation'], commands: [], settings: [] }],
  ['setting', 'Pause', { name: 'pause', value: true }],
].map(([type, name, record]) => ({ type, name, record, source: 'hand' }) as Example);

// Seeded generator so every run sees the same corpus.
export function generate(type: RecordType, count: number, seed: number, options?: { preserveObservationSource: boolean }): Example[] {
  let s = seed >>> 0;
  const rand = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = <T>(items: readonly T[]) => items[Math.floor(rand() * items.length)];
  const between = (lo: number, hi: number) => lo + rand() * (hi - lo);
  const round = (v: number, d: number) => Number(v.toFixed(d));
  const chance = (p: number) => rand() < p;
  const uuid = () => { const b = Array.from({ length: 16 }, () => Math.floor(rand() * 256)); b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80; const h = b.map(x => x.toString(16).padStart(2, '0')).join(''); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`; };

  // Field sites in both hemispheres, Assets within about 5 km of base.
  const sites = [[42.65, -73.75, 100], [41.90, -93.61, 300], [57.12, -4.71, 250], [-33.60, 150.29, 700], [-0.41, 36.95, 1850], [64.13, -21.90, 40]];
  let site = sites[0];
  const near = () => [site[0] + between(-0.045, 0.045), site[1] + between(-0.06, 0.06)];
  type Source = 'gps' | 'computed' | 'human';
  const coord = (v: number, src: Source) => (src === 'gps' ? round(v, 7) : src === 'human' ? round(v, 5) : v);
  const gpsAltitude = () => round(site[2] + between(-20, 150), 3);
  const time = () => new Date(Date.UTC(2026, 0, 1) + Math.floor(rand() * 365 * 86_400_000)).toISOString();
  const maybeFull = (v: number, d: number, pFull: number) => (chance(pFull) ? v : round(v, d));
  const descriptions = [
    ['vehicle','white pickup heading north on farm track'], ['person','person near the east gate'],
    ['vessel','small boat drifting toward the dam'], ['person','two hikers off the marked trail'],
    ['aircraft','unknown aircraft low over tree line'], ['vehicle','vehicle parked with lights on'],
    ['person','group of four people moving south across the field towards the old quarry road, one limping'],
    ['unknown','dog'],
  ] as const;
  const reasons = ['battery below return threshold', 'obstacle in path', 'GPS fix lost', 'operator override',
    'destination outside geofence', 'wind above limit for this airframe, holding position before returning'];
  const threadId = () => (chance(0.5) ? uuid() : `trk-${Math.floor(rand() * 10000).toString().padStart(4, '0')}`);

  const horizontalError = (computed: boolean) => (chance(0.8)
    ? { type: 'circle', radius: computed ? maybeFull(between(1.5, 40), 1, 0.7) : pick([1.5, 2, 2.5, 3, 5]) }
    : { type: 'ellipse', semiMajor: maybeFull(between(5, 60), 1, 0.7), semiMinor: maybeFull(between(1, 5), 1, 0.7), orientation: maybeFull(between(0, 359.9), 1, 0.7) });
  const observer = () => {
    const [la, lo] = near();
    return { latitude: coord(la, 'gps'), longitude: coord(lo, 'gps'), horizontalError: { type: 'circle', radius: pick([1.2, 1.8, 2.5, 3, 5]) },
      altitude: { value: gpsAltitude(), error: pick([3, 5, 8, 10]) } };
  };
  const reading = (lo: number, hi: number, d: number, err: number[]) => ({ value: maybeFull(between(lo, hi), d, 0.3), error: pick(err) });

  function observation() {
    const shape = pick(['point', 'point', 'point', 'point', 'point', 'bearing', 'bearing', 'bearing-range', 'bearing-range', 'range', 'area', 'area'] as const);
    const record: Record<string, unknown> = { observedAt: time() };
    let measurement: Record<string, unknown>;
    if (shape === 'point') {
      record.sensor = pick(['camera', 'camera', 'thermal', 'radar', 'lidar', 'human']);
      const src: Source = record.sensor === 'human' ? 'human' : 'computed';
      const [la, lo] = near();
      measurement = { type: 'point', latitude: coord(la, src), longitude: coord(lo, src), horizontalError: horizontalError(src === 'computed') };
      if (chance(0.3)) measurement.altitude = { value: maybeFull(site[2] + between(0, 120), 1, 0.6), error: maybeFull(between(2, 20), 1, 0.6) };
    } else if (shape === 'area') {
      const human = chance(0.5);
      record.sensor = human ? 'human' : pick(['camera', 'thermal']);
      const [la, lo] = near();
      const n = human ? 3 + Math.floor(rand() * 6) : 4;
      measurement = { type: 'area', corners: Array.from({ length: n }, (_, i) => {
        const a = (i / n) * 2 * Math.PI + between(-0.2, 0.2); const r = between(0.0002, 0.0015);
        return { latitude: coord(la + r * Math.cos(a), human ? 'human' : 'computed'), longitude: coord(lo + r * Math.sin(a), human ? 'human' : 'computed') };
      }) };
      if (chance(0.15)) measurement.altitudeBand = { bottom: 0, top: pick([50, 120, 400]) };
    } else {
      record.sensor = shape === 'range' ? 'rf' : pick(shape === 'bearing' ? ['rf', 'acoustic', 'camera'] : ['radar', 'lidar', 'camera']);
      measurement = { type: shape, observer: observer() };
      if (shape !== 'range') measurement.azimuth = { value: maybeFull(between(0, 359.99), 2, 0.3), error: pick([0.5, 1, 2, 5, 10]) };
      if (shape !== 'range' && chance(0.5)) measurement.elevation = reading(-30, 10, 2, [0.5, 1, 2]);
      if (shape !== 'bearing') measurement.range = reading(20, 3000, 1, [1, 5, 25, 100]);
    }
    record.measurement = measurement;
    // What a sensor can plausibly detect: only RF sensors see emissions, only people and radar see far vessels.
    const kinds: Record<string, string[]> = {
      rf: ['rf-emission'], acoustic: ['aircraft', 'vehicle', 'unknown'], radar: ['aircraft', 'vehicle', 'vessel', 'unknown'],
      human: ['person', 'vehicle', 'aircraft', 'vessel', 'unknown'],
    };
    record.detectedKind = pick(kinds[record.sensor as string] ?? ['person', 'vehicle', 'vessel', 'aircraft', 'unknown']);
    if (chance(0.6)) record.confidence = chance(0.5) ? Math.fround(between(0.3, 1)) : round(between(0.3, 1), 2);
    if (chance(0.3)) {
      // The legacy training corpus attributes these notes to visual sources. The new
      // evaluation assigns fresh notes separately while preserving the geometry draws.
      const [kind, note] = pick(descriptions);
      if (!options?.preserveObservationSource) {
        record.detectedKind = kind;
        if (record.sensor !== 'human') record.sensor = 'camera';
      }
      record.description = note;
    }
    if (chance(0.1)) record.objectId = uuid();
    if (chance(0.4)) record.threadId = threadId();
    return record;
  }
  const moveTo = () => {
    const [la, lo] = near();
    const c: Record<string, unknown> = { name: 'move-to', latitude: la, longitude: lo };
    if (chance(0.6)) c.altitude = pick([30, 60, 80, 120, site[2] + 100]);
    return c;
  };
  const command = () => (chance(0.7) ? moveTo() : { name: pick(['return-home', 'takeoff', 'land']) });
  const taskState = <T extends string>(states: readonly T[]) => {
    const state = pick(states);
    return state === 'failed' ? { state, reason: pick(reasons) } : { state };
  };
  const describe = () => {
    const t = pick(['quadcopter', 'fixed-wing', 'rover', 'sensor'] as const);
    if (t === 'sensor') return { type: t, reports: pick([['observation'], ['observation', 'battery'], ['observation', 'position', 'battery']]), commands: [], settings: [] };
    const reports = ['position', 'battery', 'setting', ...(chance(0.7) ? ['observation'] : []), ...(chance(0.5) ? ['camera'] : [])];
    const commands = t === 'rover' ? ['return-home', 'move-to'] : ['return-home', 'takeoff', 'land', 'move-to'];
    return { type: t, reports, commands, settings: ['pause'] };
  };

  const make: Record<RecordType, () => unknown> = {
    observation,
    position: () => { const [la, lo] = near(); return { latitude: coord(la, 'gps'), longitude: coord(lo, 'gps'), altitude: gpsAltitude(), heading: round(between(0, 359.99), 2) }; },
    battery: () => ({ percent: chance(0.7) ? Math.floor(between(5, 101)) : round(between(5, 100), 1) }),
    contact: () => ({ inContact: chance(0.8) }),
    camera: () => (chance(0.6)
      ? { bearing: round(between(0, 359.99), 2), elevation: round(between(-90, 0), 1), fovX: pick([84, 73.7, 56.5]), fovY: pick([62.2, 53.1, 42.3]) }
      : { bearing: between(0, 359.99), elevation: between(-90, 10), fovX: between(3, 84), fovY: between(2, 62) }),
    task: () => ({ taskId: uuid(), assetId: uuid(), command: command(), ...taskState(['pending', 'queued', 'running', 'done', 'failed', 'cancelled'] as const) }),
    taskQueue: () => ({ assetId: uuid(), queue: Array.from({ length: chance(0.1) ? 10 + Math.floor(rand() * 21) : Math.floor(rand() * 7) }, uuid) }),
    command,
    taskStateReport: () => ({ taskId: uuid(), ...taskState(['running', 'done', 'failed', 'cancelled'] as const) }),
    cancel: () => ({ taskId: uuid() }),
    registration: () => ({ description: describe() }),
    assetDescription: describe,
    setting: () => ({ name: 'pause', value: chance(0.5) }),
  };
  return Array.from({ length: count }, (_, i) => {
    site = pick(sites);
    return { type, name: `${type} #${i + 1}`, record: make[type](), source: 'generated' };
  });
}
