import { useEffect, useState } from 'react';
import type { GeoTIFFImage } from 'geotiff';
import { readGeoidCorners, validateGeoidGrid } from '../../shared/geoid-grid';
import { geoidCell, geoidColumns, sampleGeoid } from '../../shared/map-geometry';
import { coreHeaders, coreUrl, readSession } from './auth';

const gridPath = '/map/geoid/egm2008.tif';
type Sample = { longitude: number; latitude: number };
type Cell = ReturnType<typeof geoidCell>;
type Corners = Awaited<ReturnType<typeof readGeoidCorners>>;
type Entry = { corners: Corners } | { pending: Promise<void> } | { retryAfter: number };

let image: Promise<GeoTIFFImage> | undefined;
const cache = new Map<number, Entry>();

function grid() {
  image ??= import('geotiff').then(async ({ fromUrl }) => {
    const tiff = await fromUrl(coreUrl(gridPath).href, { headers: Object.fromEntries(coreHeaders(readSession())) },
      AbortSignal.timeout(15_000));
    const grid = await tiff.getImage();
    validateGeoidGrid(grid);
    return grid;
  }).catch(error => {
    image = undefined;
    throw error;
  });
  return image;
}

function prepare(id: number, cell: Cell) {
  const entry = cache.get(id);
  if (entry && 'corners' in entry) return;
  if (entry && 'pending' in entry) return entry.pending;
  if (entry && entry.retryAfter > Date.now()) return;
  const pending = grid().then(image => readGeoidCorners(image, cell, AbortSignal.timeout(15_000))).then(corners => {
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
  const cell = geoidCell(position);
  const entry = cache.get(cell.row * geoidColumns + cell.column);
  if (!entry || !('corners' in entry)) return;
  return position.altitude - sampleGeoid(cell, entry.corners);
}

export function altitudeConversionUnavailable(position: Sample): boolean {
  const { row, column } = geoidCell(position);
  const entry = cache.get(row * geoidColumns + column);
  return entry !== undefined && 'retryAfter' in entry;
}

export function useTerrainAltitudes(positions: readonly Sample[]) {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const cells = new Map(positions.map(position => {
      const cell = geoidCell(position);
      return [cell.row * geoidColumns + cell.column, cell] as const;
    }));
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function load() {
      const pending = [...cells].flatMap(([id, cell]) => {
        const request = prepare(id, cell);
        return request ? [request] : [];
      });
      if (pending.length) {
        await Promise.all(pending);
        if (!active) return;
        setRevision(value => value + 1);
      }
      let retryAt = Infinity;
      for (const id of cells.keys()) {
        const entry = cache.get(id);
        if (entry && 'retryAfter' in entry) retryAt = Math.min(retryAt, entry.retryAfter);
      }
      if (Number.isFinite(retryAt)) timer = setTimeout(() => void load(), Math.max(0, retryAt - Date.now()));
    }

    void load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [positions]);
  return revision;
}
