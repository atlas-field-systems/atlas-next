// PROTOTYPE, throwaway (issue #110). A tiny description of the 13 Fieldlink records,
// shared by the Atlas codec and the generated Protocol Buffers comparator.

// Number kinds decide how lossy tiers round and what range a value can take.
export type NumKind =
  | 'lat' | 'lon'          // degrees
  | 'metres'               // signed distance or altitude
  | 'error'                // non-negative 95% bound in metres, rounded up when lossy
  | 'hError'               // horizontal 95% bound in metres; lossy also absorbs the centre shift
  | 'angle360'             // [0, 360) degrees
  | 'angle90'              // [-90, 90] degrees
  | 'angleError'           // non-negative degrees, rounded up when lossy
  | 'fov'                  // (0, 180) degrees
  | 'percent'              // [0, 100]
  | 'unit';                // [0, 1]

export type Field =
  | { t: 'num'; kind: NumKind }
  | { t: 'enum'; values: readonly string[] }
  | { t: 'bool' }
  | { t: 'id' }            // identifier string, aliasable with shared context
  | { t: 'text' }          // free text
  | { t: 'time' }          // utc-milliseconds string
  | { t: 'obj'; fields: Record<string, Field>; optional?: readonly string[] }
  | { t: 'union'; tag: string; cases: Record<string, Field & { t: 'obj' }> }
  | { t: 'arr'; item: Field };

const num = (kind: NumKind): Field => ({ t: 'num', kind });
const obj = (fields: Record<string, Field>, optional: string[] = []) => ({ t: 'obj' as const, fields, optional });
const enm = (...values: string[]): Field => ({ t: 'enum', values });
const id: Field = { t: 'id' };
const text: Field = { t: 'text' };

const reading = (value: NumKind, error: NumKind) => obj({ value: num(value), error: num(error) });
const horizontalError: Field = {
  t: 'union', tag: 'type', cases: {
    circle: obj({ radius: num('hError') }),
    ellipse: obj({ semiMajor: num('hError'), semiMinor: num('hError'), orientation: num('angle360') }),
  },
};
const observer = obj({
  latitude: num('lat'), longitude: num('lon'), horizontalError, altitude: reading('metres', 'error'),
});
const azimuth = reading('angle360', 'angleError');
const elevation = reading('angle90', 'angleError');
const range = reading('metres', 'error');

const commandNames = ['return-home', 'takeoff', 'land', 'move-to'];
const command: Field = {
  t: 'union', tag: 'name', cases: {
    'return-home': obj({}), takeoff: obj({}), land: obj({}),
    'move-to': obj({ latitude: num('lat'), longitude: num('lon'), altitude: num('metres') }, ['altitude']),
  },
};
const taskStates = ['running', 'done', 'failed', 'cancelled'];

export const records = {
  observation: obj({
    observedAt: { t: 'time' },
    detectedKind: enm('rf-emission', 'person', 'vehicle', 'aircraft', 'vessel', 'unknown'),
    sensor: enm('camera', 'thermal', 'radar', 'rf', 'acoustic', 'lidar', 'human', 'other'),
    measurement: {
      t: 'union', tag: 'type', cases: {
        point: obj({ latitude: num('lat'), longitude: num('lon'), horizontalError, altitude: reading('metres', 'error') }, ['altitude']),
        bearing: obj({ observer, azimuth, elevation }, ['elevation']),
        'bearing-range': obj({ observer, azimuth, elevation, range }, ['elevation']),
        range: obj({ observer, range }),
        area: obj({
          corners: { t: 'arr', item: obj({ latitude: num('lat'), longitude: num('lon') }) },
          altitudeBand: obj({ bottom: num('metres'), top: num('metres') }),
        }, ['altitudeBand']),
      },
    },
    confidence: num('unit'), description: text, objectId: id, threadId: id,
  }, ['confidence', 'description', 'objectId', 'threadId']),
  position: obj({ latitude: num('lat'), longitude: num('lon'), altitude: num('metres'), heading: num('angle360') }),
  battery: obj({ percent: num('percent') }),
  contact: obj({ inContact: { t: 'bool' } }),
  camera: obj({ bearing: num('angle360'), elevation: num('angle90'), fovX: num('fov'), fovY: num('fov') }),
  task: obj({
    taskId: id, assetId: id, command,
    state: enm('pending', 'queued', ...taskStates), reason: text,
  }, ['reason']),
  taskQueue: obj({ assetId: id, queue: { t: 'arr', item: id } }),
  command,
  taskStateReport: obj({ taskId: id, state: enm(...taskStates), reason: text }, ['reason']),
  cancel: obj({ taskId: id }),
  registration: obj({
    description: obj({
      type: enm('quadcopter', 'fixed-wing', 'rover', 'sensor'),
      reports: { t: 'arr', item: enm('position', 'battery', 'setting', 'observation', 'camera') },
      commands: { t: 'arr', item: enm(...commandNames) },
      settings: { t: 'arr', item: enm('pause') },
    }),
  }),
  assetDescription: obj({
    type: enm('quadcopter', 'fixed-wing', 'rover', 'sensor'),
    reports: { t: 'arr', item: enm('position', 'battery', 'setting', 'observation', 'camera') },
    commands: { t: 'arr', item: enm(...commandNames) },
    settings: { t: 'arr', item: enm('pause') },
  }),
  setting: obj({ name: enm('pause'), value: { t: 'bool' } }),
} satisfies Record<string, Field>;

export type RecordType = keyof typeof records;
export const recordTypes = Object.keys(records) as RecordType[];
