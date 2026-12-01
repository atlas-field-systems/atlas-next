export type AreaCentre = { longitude: number; latitude: number };
export type AreaSelection = { centre: AreaCentre; side: number };
export type OperatingArea = AreaSelection & {
  bounds: { west: number; south: number; east: number; north: number };
};
export type AreaProgress = { percent: number; done: number; failed: number; total: number };
export type AdminOperatingArea = { area: OperatingArea | null; progress: AreaProgress };

export const mercatorLatitude = Math.atan(Math.sinh(Math.PI)) * 180 / Math.PI;
const metresPerDegree = 2 * Math.PI * 6378137 / 360;
const wrap = (longitude: number) => longitude < -180 ? longitude + 360 : longitude > 180 ? longitude - 360 : longitude;

export function operatingArea(selection: AreaSelection): OperatingArea | undefined {
  const { centre: { latitude, longitude }, side } = selection;
  const halfHeight = side / (2 * metresPerDegree);
  const south = latitude - halfHeight;
  const north = latitude + halfHeight;
  const halfWidth = halfHeight / Math.cos(latitude * Math.PI / 180);
  if (south < -mercatorLatitude || north > mercatorLatitude || halfWidth >= 180) return;
  return { ...selection, bounds: { west: wrap(longitude - halfWidth), south, east: wrap(longitude + halfWidth), north } };
}
