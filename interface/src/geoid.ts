import { useEffect, useState } from 'react';
import type { GeoTIFFImage } from 'geotiff';
import type { Asset } from './picture';

const gridUrl = 'https://cdn.proj.org/us_nga_egm08_25.tif';
const columns = 8640;
const rows = 4321;
type Sample = { longitude: number; latitude: number };
type Cell = { column: number; row: number; x: number; y: number };
type Corners = readonly [number, number, number, number];
type Entry = { corners: Corners } | { pending: Promise<void> } | { retryAfter: number };

let image: Promise<GeoTIFFImage> | undefined;
const cache = new Map<number, Entry>();

function cellAt({ longitude, latitude }: Sample): Cell {
  const x = (((longitude + 180) % 360 + 360) % 360) * 24;
  const y = (90 - latitude) * 24;
  return { column: Math.floor(x), row: Math.min(rows - 2, Math.floor(y)), x, y };
}

function grid() {
  image ??= import('geotiff').then(async ({ fromUrl }) => {
    const grid = await (await fromUrl(gridUrl)).getImage();
    if (grid.getWidth() !== columns || grid.getHeight() !== rows || grid.pixelIsArea() ||
      grid.getOrigin()[0] !== -180 || grid.getOrigin()[1] !== 90) throw new Error('Unexpected EGM2008 grid');
    return grid;
  }).catch(error => {
    image = undefined;
    throw error;
  });
  return image;
}

async function readCorners({ column, row }: Cell): Promise<Corners> {
  const raster = await grid();
  async function read(west: number, width: number) {
    return raster.readRasters({ window: [west, row, west + width, row + 2], interleave: true, samples: [0],
      signal: AbortSignal.timeout(15_000) });
  }
  if (column === columns - 1) {
    const [west, east] = await Promise.all([read(column, 1), read(0, 1)]);
    return [west[0], east[0], west[1], east[1]];
  }
  const window = await read(column, 2);
  return [window[0], window[1], window[2], window[3]];
}

function prepare(position: Sample) {
  const cell = cellAt(position);
  const id = cell.row * columns + cell.column;
  const entry = cache.get(id);
  if (entry && 'corners' in entry) return;
  if (entry && 'pending' in entry) return entry.pending;
  if (entry && entry.retryAfter > Date.now()) return;
  const pending = readCorners(cell).then(corners => {
    if (!corners.every(Number.isFinite)) throw new Error('Invalid EGM2008 undulation');
    cache.set(id, { corners });
  }).catch(() => {
    cache.set(id, { retryAfter: Date.now() + 30_000 });
  });
  cache.set(id, { pending });
  return pending;
}

// h = H + N. Subtract the geoid undulation N from ellipsoid height h.
export function terrainAltitude(position: Sample & { altitude: number }): number | undefined {
  const { row, column, x, y } = cellAt(position);
  const entry = cache.get(row * columns + column);
  if (!entry || !('corners' in entry)) return;
  const [northWest, northEast, southWest, southEast] = entry.corners;
  const north = northWest + (northEast - northWest) * (x - column);
  const south = southWest + (southEast - southWest) * (x - column);
  return position.altitude - (north + (south - north) * (y - row));
}

export function altitudeConversionUnavailable(position: Sample): boolean {
  const { row, column } = cellAt(position);
  const entry = cache.get(row * columns + column);
  return entry !== undefined && 'retryAfter' in entry;
}

export function useAircraftAltitude(assets: readonly Asset[], enabled: boolean) {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const pending = assets.flatMap(({ description, reports: { position } }) => {
      if (!position || (description.type !== 'quadcopter' && description.type !== 'fixed-wing')) return [];
      const request = prepare(position);
      return request ? [request] : [];
    });
    if (!pending.length) return;
    let active = true;
    void Promise.all(pending).then(() => {
      if (active) setRevision(value => value + 1);
    });
    return () => { active = false; };
  }, [assets, enabled]);
  return revision;
}
