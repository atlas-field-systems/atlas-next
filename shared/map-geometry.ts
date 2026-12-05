import { validate } from '@atlas/protocol';
import { DEG_TO_RAD, WEB_MERCATOR_CIRCUMFERENCE_M, mercatorLatitude } from './geodesy.ts';
export type AreaCentre = { longitude: number; latitude: number };
export type AreaSelection = { centre: AreaCentre; side: number };
export type OperatingArea = AreaSelection & {
  bounds: { west: number; south: number; east: number; north: number };
};
export type AreaProgress = { percent: number; done: number; failed: number; total: number };
export type AdminOperatingArea = { area: OperatingArea | null; progress: AreaProgress };

export function isAdminOperatingArea(body: unknown): body is AdminOperatingArea {
  return validate('adminOperatingAreaResponse', body).length === 0;
}

const metresPerDegree = WEB_MERCATOR_CIRCUMFERENCE_M / 360;
const wrap = (longitude: number) => longitude < -180 ? longitude + 360 : longitude > 180 ? longitude - 360 : longitude;

export function operatingArea(selection: AreaSelection): OperatingArea | undefined {
  const { centre: { latitude, longitude }, side } = selection;
  const halfHeight = side / (2 * metresPerDegree);
  const south = latitude - halfHeight;
  const north = latitude + halfHeight;
  const halfWidth = halfHeight / Math.cos(latitude * DEG_TO_RAD);
  if (south < -mercatorLatitude || north > mercatorLatitude || halfWidth >= 180) return;
  return { ...selection, bounds: { west: wrap(longitude - halfWidth), south, east: wrap(longitude + halfWidth), north } };
}

export const geoidColumns = 8640;
export const geoidRows = 4321;

export function geoidCell({ longitude, latitude }: { longitude: number; latitude: number }) {
  const wrapped = (longitude + 180) % 360;
  const x = (wrapped < 0 ? wrapped + 360 : wrapped) * 24;
  const y = (90 - latitude) * 24;
  const column = Math.floor(x);
  const row = Math.min(geoidRows - 2, Math.floor(y));
  return { column, row, x: x - column, y: y - row };
}

export function sampleGeoid({ x, y }: { x: number; y: number }, corners: ArrayLike<number>) {
  const north = corners[0] + (corners[1] - corners[0]) * x;
  const south = corners[2] + (corners[3] - corners[2]) * x;
  return north + (south - north) * y;
}
