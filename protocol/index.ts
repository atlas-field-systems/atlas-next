import openRun from './definitions/run/open-run.json' with { type: 'json' };
import observation from './definitions/reports/observation.json' with { type: 'json' };
import observationArea from './definitions/reports/observation-area.json' with { type: 'json' };
import geoFeature from './definitions/map/geo-feature.json' with { type: 'json' };
import objectDeletedSchema from './definitions/map/object-deleted.json' with { type: 'json' };
import objectSchema from './definitions/map/object.json' with { type: 'json' };
import heightsRequest from './definitions/map-data/heights-request.json' with { type: 'json' };
import heightsResponse from './definitions/map-data/heights-response.json' with { type: 'json' };
import setOperatingAreaRequest from './definitions/map-data/set-operating-area-request.json' with { type: 'json' };
import operatingAreaResponse from './definitions/map-data/operating-area-response.json' with { type: 'json' };
import adminOperatingAreaResponse from './definitions/map-data/admin-operating-area-response.json' with { type: 'json' };
import manifest from "./package.json" with { type: "json" };
export const protocolVersion = manifest.version;
import setting from './definitions/asset/setting.json' with { type: 'json' };
import contact from './definitions/reports/contact.json' with { type: 'json' };
import battery from './definitions/reports/battery.json' with { type: 'json' };
import camera from './definitions/reports/camera.json' with { type: 'json' };
import position from './definitions/reports/position.json' with { type: 'json' };
import { Ajv, type ValidateFunction } from 'ajv';
import command from './definitions/tasks/command.json' with { type: 'json' };
import assetDescription from './definitions/asset/asset-description.json' with { type: 'json' };
import registration from './definitions/asset/registration.json' with { type: 'json' };
import commandAvailability from './definitions/asset/command-availability.json' with { type: 'json' };
import ids from './definitions/ids.json' with { type: 'json' };
import text from './definitions/text.json' with { type: 'json' };
import taskQueue from './definitions/tasks/task-queue.json' with { type: 'json' };
import taskStateReport from './definitions/tasks/task-state-report.json' with { type: 'json' };
import task from './definitions/tasks/task.json' with { type: 'json' };
import cancel from './definitions/tasks/cancel.json' with { type: 'json' };

const ajv = new Ajv({ allErrors: true });
ajv.addSchema([command, setting, ids, text]);
export const isAssetId = ajv.compile<string>({ $ref: 'urn:atlas:ids#/definitions/assetId' });
export const isObjectId = ajv.compile<string>({ $ref: 'urn:atlas:ids#/definitions/objectId' });
ajv.addFormat("utc-milliseconds", value => {
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value;
});
export type ObservationPosition = [number, number];
export type ObservationLinearRing = ObservationPosition[];
export type ObservationArea =
  | { type: 'Polygon'; coordinates: ObservationLinearRing[] }
  | { type: 'MultiPolygon'; coordinates: ObservationLinearRing[][] };

export type ObservationReading = { value: number; error: number };
export type ObservationHorizontalError =
  | { type: 'circle'; radius: number }
  | { type: 'ellipse'; semiMajor: number; semiMinor: number; orientation: number };
export type ObservationObserver = {
  latitude: number; longitude: number; horizontalError: ObservationHorizontalError; altitude: ObservationReading;
};
export type ObservationMeasurement =
  | { type: 'point'; latitude: number; longitude: number; horizontalError: ObservationHorizontalError; altitude?: ObservationReading }
  | { type: 'bearing'; observer: ObservationObserver; azimuth: ObservationReading; elevation?: ObservationReading }
  | { type: 'bearing-range'; observer: ObservationObserver; azimuth: ObservationReading; elevation?: ObservationReading; range: ObservationReading }
  | { type: 'range'; observer: ObservationObserver; range: ObservationReading }
  | { type: 'area'; corners: { latitude: number; longitude: number }[]; altitudeBand?: { bottom: number; top: number } };

export type ObservationIndexFields = { observedAt: string; threadId?: string; measurement: ObservationMeasurement };
export const isObservation = ajv.compile<ObservationIndexFields>(observation);
const isObservationAreaSchema = ajv.compile<ObservationArea>(observationArea);

function ringsClosed(area: ObservationArea): boolean {
  const rings = area.type === 'Polygon' ? area.coordinates : area.coordinates.flat();
  return rings.every(ring => {
    const first = ring[0];
    const last = ring[ring.length - 1];
    return first[0] === last[0] && first[1] === last[1];
  });
}

export function isObservationArea(value: unknown): value is ObservationArea {
  return isObservationAreaSchema(value) && ringsClosed(value);
}

export type CameraReport = { bearing: number; elevation: number; fovX: number; fovY: number };
export const isCameraReport = ajv.compile<CameraReport>(camera);

export const commandOrder = Object.freeze(command.definitions.name.enum);
export const reportKinds = Object.freeze(assetDescription.properties.reports.items.enum);
export type AssetDescription = { type: string; commands: string[]; reports: string[]; settings: string[] };
export type CommandAvailability = { availableCommands: string[] };
export type AssetRegistration = { description: AssetDescription } & CommandAvailability;
const isAssetDescription = ajv.compile<AssetDescription>(assetDescription);
export const isCommandAvailability = ajv.compile<CommandAvailability>(commandAvailability);
export const isAssetRegistration = ajv.compile<AssetRegistration>(registration);
const isContact = ajv.compile<{ inContact: boolean }>(contact);
type Setting = { name: 'pause'; value: boolean };
const isSetting = ajv.compile<Setting>(setting);

export function commandAvailabilityErrors(description: AssetDescription, { availableCommands }: CommandAvailability): string[] {
  return availableCommands.filter(name => !description.commands.includes(name))
    .map(name => `Available Command ${name} is not in the Asset description`);
}

const valueReportValidators = {
  battery: ajv.compile(battery),
  camera: isCameraReport,
  position: ajv.compile(position),
};

export type ValueReportKind = keyof typeof valueReportValidators;
type AssetReportRefusal = { error: string } | { reasons: string[] };
type AssetReportCheck =
  | { kind: ValueReportKind; payload: unknown }
  | { kind: 'contact'; payload: { inContact: boolean } }
  | { kind: 'commandAvailability'; payload: CommandAvailability }
  | { kind: 'observation'; payload: ObservationIndexFields }
  | { kind: 'setting'; payload: Setting }
  | AssetReportRefusal;

// What an Asset may send in a Fieldlink `report` frame. The Fieldlink judges contact and the gateway
// reports it (D20); Observations have their own `observation` frame (D122).
export const fieldlinkReportKinds: readonly string[] =
  Object.freeze([...reportKinds.filter(kind => kind !== 'observation'), 'commandAvailability']);

function isValueReportKind(kind: string): kind is ValueReportKind {
  return Object.hasOwn(valueReportValidators, kind);
}

// One error order for every door: an undeclared kind, then the payload, then the setting name.
export function validateAssetReport(description: AssetDescription, kind: 'setting', payload: unknown):
  { kind: 'setting'; payload: Setting } | AssetReportRefusal;
export function validateAssetReport(description: AssetDescription, kind: string, payload: unknown): AssetReportCheck;
export function validateAssetReport(description: AssetDescription, kind: string, payload: unknown): AssetReportCheck {
  // The gateway reports contact for every Asset (D20).
  if (kind === 'contact') {
    return isContact(payload) ? { kind, payload } : { reasons: validationErrors(isContact) };
  }
  if (kind === 'commandAvailability') {
    if (!isCommandAvailability(payload)) return { reasons: validationErrors(isCommandAvailability) };
    const reasons = commandAvailabilityErrors(description, payload);
    return reasons.length ? { reasons } : { kind, payload };
  }
  if (!reportKinds.includes(kind) || !description.reports.includes(kind)) return { error: 'Unsupported report kind' };
  if (kind === 'observation') {
    return isObservation(payload) ? { kind, payload } : { reasons: validationErrors(isObservation) };
  }
  if (kind === 'setting') {
    if (!isSetting(payload)) return { reasons: validationErrors(isSetting) };
    if (!description.settings.includes(payload.name)) return { error: 'Undeclared Asset setting' };
    return { kind, payload };
  }
  if (isValueReportKind(kind)) {
    const check = valueReportValidators[kind];
    return check(payload) ? { kind, payload } : { reasons: validationErrors(check) };
  }
  return { error: 'Unsupported report kind' };
}

const validators = {
  ...valueReportValidators,
  openRun: ajv.compile(openRun),
  observation: isObservation,
  observationArea: isObservationAreaSchema,
  geoFeature: ajv.compile(geoFeature),
  objectDeleted: ajv.compile(objectDeletedSchema),
  object: ajv.compile(objectSchema),
  heightsRequest: ajv.compile(heightsRequest),
  heightsResponse: ajv.compile(heightsResponse),
  setOperatingAreaRequest: ajv.compile(setOperatingAreaRequest),
  operatingAreaResponse: ajv.compile(operatingAreaResponse),
  adminOperatingAreaResponse: ajv.compile(adminOperatingAreaResponse),
  setting: isSetting,
  contact: isContact,
  command: ajv.compile(command),
  assetDescription: isAssetDescription,
  commandAvailability: isCommandAvailability,
  taskQueue: ajv.compile(taskQueue),
  taskStateReport: ajv.compile(taskStateReport),
  task: ajv.compile(task),
  cancel: ajv.compile(cancel),
  registration: isAssetRegistration,
};

export function validate(kind: keyof typeof validators, record: unknown): string[] {
  const check = validators[kind];
  if (!check(record)) return validationErrors(check);
  if (kind === 'observationArea' && !ringsClosed(record as ObservationArea)) {
    return ['linear ring must start and end at the same position'];
  }
  return [];
}

export function validationErrors(check: ValidateFunction): string[] {
  return (check.errors ?? []).map(error =>
    [error.instancePath, error.message].filter(Boolean).join(' '));
}
