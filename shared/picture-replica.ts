import { isAssetId, isCameraReport, isCommandAvailability, isObjectId, isObservation, isObservationArea, validate,
  type AssetDescription, type CameraReport, type ObservationArea, type ObservationIndexFields } from '@atlas/protocol';
import { isRecord } from './record.ts';

export type AssetPosition = { latitude: number; longitude: number; altitude: number; heading: number };
export type AssetSettingRequest = { name: 'pause'; value: boolean; awaitingAsset: boolean };
export type Command =
  | { name: 'return-home' | 'takeoff' | 'land' }
  | { name: 'move-to'; latitude: number; longitude: number; altitude?: number };
export type Task = {
  taskId: string;
  assetId: string;
  command: Command;
  state: 'pending' | 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  reason?: string;
};
export type GeoGeometry = {
  kind: 'point' | 'line' | 'area';
  vertices: { latitude: number; longitude: number }[];
  name?: string;
};

// The report kinds this client reads. Core may send others in the same object; read them with otherReports.
type AssetReports = {
  position?: AssetPosition;
  battery?: { percent: number };
  camera?: CameraReport;
  settings?: Record<string, boolean>;
};

type PictureRecord = {
  gateways: { gatewayId: string; inContact: boolean };
  assets: {
    assetId: string;
    gatewayId: string;
    description: AssetDescription & { type: 'quadcopter' | 'fixed-wing' | 'rover' | 'sensor' };
    availableCommands: string[];
    reports: AssetReports;
    inContact: boolean | null;
    requestedSettings: AssetSettingRequest[];
  };
  tasks: { task: Task; requests: { cancelRequested?: true }; stale?: boolean };
  taskQueues: { assetId: string; queue: string[]; wanted: string[]; awaitingAsset: boolean; stale: boolean };
  observations: {
    observationId: string;
    assetId?: string;
    pluginId?: string;
    payload: ObservationIndexFields & { detectedKind: string; sensor: string; description?: string; objectId?: string; confidence?: number };
    area?: ObservationArea;
  };
  geoFeatures: { type: 'geoFeature'; featureId: string; geometry: GeoGeometry };
  objects: { type: 'object'; objectId: string; timestamp: string; name: string; addedBy: string; size: number };
};

export type PictureCollection = keyof PictureRecord;
export type Picture = { [Collection in PictureCollection]: PictureRecord[Collection][] };
export type PictureChange = { changed: Partial<Picture>; removed: Partial<Record<PictureCollection, string[]>> };
export type PictureMessage = ({ type: 'picture' } & Picture) | ({ type: 'pictureChange' } & PictureChange);

const pictureRecordKeys = {
  gateways: ['gatewayId'],
  assets: ['assetId'],
  tasks: ['task', 'taskId'],
  taskQueues: ['assetId'],
  observations: ['observationId'],
  geoFeatures: ['featureId'],
  objects: ['objectId']
} as const satisfies Record<PictureCollection, readonly string[]>;

export const pictureCollections = Object.freeze(Object.keys(pictureRecordKeys) as PictureCollection[]);

function isId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

export function hasObservationMaker({ assetId, pluginId }: Row): boolean {
  return (isId(assetId) && pluginId === undefined) || (isId(pluginId) && assetId === undefined);
}

export function pictureRecordKey(collection: PictureCollection, row: unknown): string | undefined {
  let key = row;
  for (const field of pictureRecordKeys[collection]) key = isRecord(key) ? key[field] : undefined;
  if (isId(key)) return key;
}

type Row = Record<string, unknown>;
type Check = (value: unknown) => boolean;
type Field = { check: Check; optional?: boolean; fields?: Fields };
type Fields = Record<string, Field>;

const required = (check: Check): Field => ({ check });
const optional = (check: Check): Field => ({ check, optional: true });
const boolean = (value: unknown) => typeof value === 'boolean';
const contact = (value: unknown) => value === null || boolean(value);
const ids = (value: unknown) => Array.isArray(value) && value.every(isId);
const protocol = (kind: Parameters<typeof validate>[0]): Check => value => validate(kind, value).length === 0;
const taskOrder = required(queue => validate('taskQueue', { assetId: 'A1', queue }).length === 0);

const fields = {
  gateways: { gatewayId: required(isId), inContact: required(boolean) },
  assets: {
    assetId: required(isId), gatewayId: required(isId), description: required(protocol('assetDescription')),
    availableCommands: required(value => isCommandAvailability({ availableCommands: value })),
    inContact: required(contact),
    requestedSettings: required(value => Array.isArray(value) && value.every((setting: unknown) =>
      isRecord(setting) && setting.name === 'pause' && boolean(setting.value) && boolean(setting.awaitingAsset))),
    reports: { check: isRecord, fields: {
      position: optional(protocol('position')), battery: optional(protocol('battery')), camera: optional(isCameraReport),
      settings: optional(value => isRecord(value) && Object.values(value).every(boolean))
    } }
  },
  tasks: {
    task: required(protocol('task')),
    requests: required(value => isRecord(value) && (value.cancelRequested === undefined || value.cancelRequested === true)),
    stale: optional(boolean)
  },
  taskQueues: {
    assetId: required(isId), queue: taskOrder, wanted: taskOrder, awaitingAsset: required(boolean), stale: required(boolean)
  },
  observations: {
    observationId: required(isId), payload: required(isObservation), area: optional(isObservationArea)
  },
  geoFeatures: {
    type: required(value => value === 'geoFeature'), featureId: required(isId),
    geometry: required(value => value !== null && validate('geoFeature', { type: 'geoFeature', featureId: 'geometry', geometry: value }).length === 0)
  },
  objects: {
    type: required(value => value === 'object'), objectId: required(isObjectId), timestamp: required(isId),
    name: required(isId), addedBy: required(isId), size: required(value => typeof value === 'number' && Number.isInteger(value) && value >= 0)
  }
} satisfies { [Collection in PictureCollection]:
  Record<Exclude<keyof PictureRecord[Collection], Collection extends 'observations' ? 'assetId' | 'pluginId' : never>, Field> };

const knownReports = new Set(Object.keys(fields.assets.reports.fields));

// Report kinds the client has no display for, with their values as sent (D394).
export function otherReports(reports: AssetReports): [string, unknown][] {
  const entries: [string, unknown][] = Object.entries(reports);
  return entries.filter(([kind]) => !knownReports.has(kind));
}

export type UnreadablePictureRecord = {
  [Collection in PictureCollection]: {
    collection: Collection;
    id?: string;
    assetId?: string;
    parts: readonly string[];
    record: Readonly<Partial<PictureRecord[Collection]>>;
    location?: PictureRecordLocation;
  }
}[PictureCollection];

type PictureRecordLocation =
  | { kind: 'coordinates'; latitude: number; longitude: number }
  | { kind: 'measurement'; measurement: ObservationIndexFields['measurement'] };

export type PictureResult = { kind: 'applied'; picture: Picture; unreadable: UnreadablePictureRecord[] } |
  { kind: 'unreadableMessage' };

type ReadRow = { record: Row; complete: boolean; parts: string[] };
type StoredRow = { record: Row; complete: boolean; issue?: UnreadablePictureRecord };

function readFields(fields: Fields, row: Row, previous: Row, prefix = ''): ReadRow {
  const record = { ...row };
  const parts: string[] = [];
  let complete = true;
  for (const [name, field] of Object.entries(fields)) {
    const value = row[name];
    const last = previous[name];
    if (value === undefined && field.optional) continue;
    if (!field.check(value)) {
      parts.push(prefix + name);
      if (last !== undefined) record[name] = last;
      else {
        delete record[name];
        if (!field.optional) complete = false;
      }
    } else if (field.fields && isRecord(value)) {
      const child = readFields(field.fields, value, isRecord(last) ? last : {}, prefix + name + '.');
      record[name] = child.record;
      parts.push(...child.parts);
      complete &&= child.complete;
    }
  }
  return { record, complete, parts };
}

function readRow(collection: PictureCollection, value: unknown, previous: Row = {}): ReadRow {
  if (!isRecord(value)) return { record: {}, complete: false, parts: ['record'] };
  const result = readFields(fields[collection], value, previous);
  // A Task stays with the Asset it was sent to.
  if (collection === 'tasks' && isRecord(previous.task) && isRecord(result.record.task) &&
      result.record.task.assetId !== previous.task.assetId) {
    result.record.task = previous.task;
    result.parts.push('task');
  }
  if (collection === 'observations' && !hasObservationMaker(value)) {
    result.parts.push('maker');
    delete result.record.assetId;
    delete result.record.pluginId;
    if (isId(previous.assetId)) result.record.assetId = previous.assetId;
    else if (isId(previous.pluginId)) result.record.pluginId = previous.pluginId;
    else result.complete = false;
  }
  return result;
}

function readCoordinates(value: unknown): Extract<PictureRecordLocation, { kind: 'coordinates' }> | undefined {
  if (!isRecord(value)) return;
  const { latitude, longitude } = value;
  if (typeof latitude === 'number' && Math.abs(latitude) <= 90 &&
      typeof longitude === 'number' && Math.abs(longitude) <= 180) {
    return { kind: 'coordinates', latitude, longitude };
  }
}

function firstReadableCoordinate(value: unknown) {
  if (!Array.isArray(value)) return;
  for (const vertex of value) {
    const point = readCoordinates(vertex);
    if (point) return point;
  }
}

function unreadableLocation(collection: PictureCollection, record: Row, value: unknown): PictureRecordLocation | undefined {
  if (!isRecord(value)) return;
  switch (collection) {
    case 'assets': {
      const last = record.reports;
      return (isRecord(last) ? readCoordinates(last.position) : undefined) ??
        (isRecord(value.reports) ? readCoordinates(value.reports.position) : undefined);
    }
    case 'tasks': {
      const task = record.task ?? value.task;
      const command = isRecord(task) ? task.command : undefined;
      if (isRecord(command) && command.name === 'move-to') return readCoordinates(command);
      return;
    }
    case 'geoFeatures': {
      const geometry = record.geometry ?? value.geometry;
      if (isRecord(geometry)) return firstReadableCoordinate(geometry.vertices);
      return;
    }
    case 'observations': {
      const payload = record.payload ?? value.payload;
      if (isRecord(payload) && isRecord(payload.measurement)) {
        const { measurement } = payload;
        // Check the reported measurement independently of the Observation metadata.
        const candidate = { measurement, observedAt: '1970-01-01T00:00:00.000Z', detectedKind: 'unknown', sensor: 'other' };
        if (isObservation(candidate)) return { kind: 'measurement', measurement: candidate.measurement };
        const point = measurement.type === 'point' ? readCoordinates(measurement)
          : measurement.type === 'area' ? firstReadableCoordinate(measurement.corners)
          : measurement.type === 'bearing' || measurement.type === 'range' || measurement.type === 'bearing-range'
            ? readCoordinates(measurement.observer)
          : undefined;
        if (point) return point;
      }
      if (isObservationArea(record.area)) {
        const polygon = record.area.type === 'Polygon' ? record.area.coordinates : record.area.coordinates[0];
        const [longitude, latitude] = polygon[0][0];
        return { kind: 'coordinates', latitude, longitude };
      }
      return;
    }
  }
}

function unreadableRecord(collection: PictureCollection, id: string | undefined, row: ReadRow, value: unknown): UnreadablePictureRecord {
  let assetId = row.record.assetId;
  if (collection === 'tasks') {
    const task = isRecord(value) && isRecord(value.task) ? value.task : undefined;
    const retained = row.record.task;
    assetId = isRecord(retained) ? retained.assetId : isAssetId(task?.assetId) ? task.assetId : undefined;
  }
  const location = unreadableLocation(collection, row.record, value);
  // Each field here passed its collection's check or comes from an earlier readable part.
  return { collection, ...(id !== undefined && { id }), ...(isId(assetId) && { assetId }),
    parts: row.parts, record: row.record, ...(location && { location }) } as UnreadablePictureRecord;
}

function messageParts(frame: unknown, initialized: boolean) {
  if (!isRecord(frame)) return;
  if (frame.type === 'picture' && pictureCollections.every(name => Array.isArray(frame[name]))) {
    return { snapshot: true, changed: frame, removed: {} };
  }
  if (!initialized || frame.type !== 'pictureChange' || !isRecord(frame.changed) || !isRecord(frame.removed)) return;
  const { changed, removed } = frame;
  if (!Object.entries(changed).every(([name, rows]) => Object.hasOwn(pictureRecordKeys, name) && Array.isArray(rows)) ||
      !Object.entries(removed).every(([name, keys]) => Object.hasOwn(pictureRecordKeys, name) && ids(keys))) return;
  return { snapshot: false, changed, removed };
}

export function createPictureReplica() {
  const collections = pictureCollections.map(name => {
    const records = new Map<string, StoredRow>();
    const anonymous: UnreadablePictureRecord[] = [];
    const rows: Row[] = [];
    const unreadable: UnreadablePictureRecord[] = [];
    return { name, records, anonymous, rows, unreadable };
  });
  let initialized = false;
  let unreadableTaskOwners = new Map<string, string>();

  return {
    apply(frame: unknown): PictureResult {
      const message = messageParts(frame, initialized);
      // A delta after a missed message cannot restore the copy. Wait for a new snapshot.
      initialized = message !== undefined;
      if (!message) return { kind: 'unreadableMessage' };
      const { snapshot, changed, removed } = message;

      for (const collection of collections) {
        const { name, records: previous } = collection;
        const deletions = removed[name];
        const additions = changed[name];
        if (!Array.isArray(deletions) && !Array.isArray(additions)) continue;
        if (snapshot) {
          collection.records = new Map();
          collection.anonymous = [];
        }
        const { records, anonymous } = collection;
        if (Array.isArray(deletions)) {
          for (const id of deletions) if (typeof id === 'string') records.delete(id);
        }
        if (Array.isArray(additions)) {
          for (const value of additions) {
            const id = pictureRecordKey(name, value);
            if (id === undefined) anonymous.push(unreadableRecord(name, id, readRow(name, value), value));
            else {
              const row = readRow(name, value, previous.get(id)?.record);
              const issue = row.parts.length ? unreadableRecord(name, id, row, value) : undefined;
              records.set(id, { record: row.record, complete: row.complete, issue });
            }
          }
        }
        const rows: Row[] = [];
        const unreadable: UnreadablePictureRecord[] = [];
        for (const row of records.values()) {
          if (row.complete) rows.push(row.record);
          if (row.issue) unreadable.push(row.issue);
        }
        collection.rows = rows;
        collection.unreadable = unreadable.concat(anonymous);
      }
      // The collection table supplies every key and only rows with every required field readable.
      const picture = Object.fromEntries(collections.map(({ name, rows }) => [name, rows])) as Picture;
      const issues = collections.flatMap(collection => collection.unreadable);
      const queues = [...picture.taskQueues, ...issues.flatMap(issue => issue.collection === 'taskQueues' ? [issue.record] : [])];
      const taskOwners = new Map<string, string>();
      const unreadable = issues.map(issue => {
        const { collection, id } = issue;
        if (collection !== 'tasks' || id === undefined) return issue;
        // Keep a trusted owner if the Task leaves its queue before the record is repaired.
        const owner = issue.record.task?.assetId ?? queues.find(({ assetId, queue, wanted }) =>
          assetId !== undefined && (queue?.includes(id) || wanted?.includes(id)))?.assetId ?? unreadableTaskOwners.get(id);
        if (owner === undefined) return issue;
        taskOwners.set(id, owner);
        return { ...issue, assetId: owner };
      });
      unreadableTaskOwners = taskOwners;
      return { kind: 'applied', picture, unreadable };
    }
  };
}
