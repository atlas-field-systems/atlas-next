import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { validate } from '@atlas/protocol';
import type { GeoTIFFImage } from 'geotiff';
import type { Route } from '../http/routing.ts';
import { missingFile, withLocalGeoTiff } from './local-geotiff.ts';
import { mercator, mercatorLatitude, terrainPixels, terrariumHeight, tileResolution, tileSize, type Point, type TerrainSample } from './terrain.ts';
import { worldMaxZoom, worldTilePath } from './world-layer.ts';

type Height = Point & { height: number; source: string; resolution: number };
type ReadTile = (zoom: number, x: number, y: number) => Promise<Uint8Array | undefined>;

const gridColumns = 8640;
const gridRows = 4321;

function tilePosition(position: ReturnType<typeof mercator>, zoom: number) {
  const scale = 2 ** zoom;
  const x = position.x * scale;
  const y = position.y * scale;
  const column = Math.floor(x);
  const row = Math.min(scale - 1, Math.floor(y));
  return { column, row, x: x - column, y: y - row };
}

async function geoidUndulation(grid: GeoTIFFImage, { longitude, latitude }: Point) {
  const x = ((longitude + 180) * 24) % gridColumns;
  const y = (90 - latitude) * 24;
  const column = Math.floor(x);
  const row = Math.min(gridRows - 2, Math.floor(y));
  const read = (west: number, width: number) => grid.readRasters({
    window: [west, row, west + width, row + 2], interleave: true, samples: [0]
  });
  let corners;
  if (column === gridColumns - 1) {
    const [west, east] = await Promise.all([read(column, 1), read(0, 1)]);
    corners = [west[0], east[0], west[1], east[1]];
  } else {
    corners = await read(column, 2);
  }
  const [northWest, northEast, southWest, southEast] = corners;
  const north = northWest + (northEast - northWest) * (x - column);
  const south = southWest + (southEast - southWest) * (x - column);
  return north + (south - north) * (y - row);
}

export function mapHeights(world: string, maxZoom = worldMaxZoom, readTile: ReadTile = (zoom, x, y) =>
  readFile(worldTilePath(world, 'terrain', zoom, x, y)).catch(missingFile),
  readDatasets?: (points: readonly Point[]) => Promise<(TerrainSample | undefined)[]>) {
  // Retain input order and keep a slot for each unavailable sample for in-process callers.
  async function lookupHeights(points: readonly Point[]): Promise<(Height | undefined)[]> {
    const terrain = await readDatasets?.(points) ?? Array.from<TerrainSample | undefined>({ length: points.length });
    let pending = points.flatMap((point, index) => Math.abs(point.latitude) <= mercatorLatitude
      ? [{ index, position: mercator(point) }]
      : []);
    for (let zoom = maxZoom; zoom >= 0 && pending.length; zoom--) {
      pending = pending.filter(sample => {
        const downloaded = terrain[sample.index];
        return !downloaded || tileResolution(zoom) * sample.position.scale <= downloaded.resolution;
      });
      const tiles = Map.groupBy(pending, sample => {
        const { column, row } = tilePosition(sample.position, zoom);
        return `${column}/${row}`;
      });
      pending = [];
      for (const samples of tiles.values()) {
        const { column, row } = tilePosition(samples[0].position, zoom);
        const bytes = await readTile(zoom, column, row);
        if (!bytes) {
          pending.push(...samples);
          continue;
        }
        const data = await terrainPixels(bytes);
        for (const sample of samples) {
          const { x, y } = tilePosition(sample.position, zoom);
          const pixel = (Math.min(tileSize - 1, Math.floor(y * tileSize)) * tileSize + Math.floor(x * tileSize)) * 4;
          const orthometricHeight = terrariumHeight(data, pixel);
          if (orthometricHeight === undefined) {
            pending.push(sample);
            continue;
          }
          const resolution = tileResolution(zoom) * sample.position.scale;
          terrain[sample.index] = { orthometricHeight, resolution, source: 'Mapterhorn' };
        }
      }
    }
    const heights = Array.from<Height | undefined>({ length: points.length });
    if (!terrain.some(Boolean)) return heights;

    await withLocalGeoTiff(join(world, 'geoid', 'egm2008.tif'), async tiff => {
      const grid = await tiff.getImage();
      const [west, north] = grid.getOrigin();
      if (grid.getWidth() !== gridColumns || grid.getHeight() !== gridRows || grid.pixelIsArea() || west !== -180 || north !== 90)
        throw new Error('Unexpected EGM2008 grid');
      for (const [index, sample] of terrain.entries()) {
        if (!sample) continue;
        const point = points[index];
        const undulation = await geoidUndulation(grid, point);
        // Ellipsoid height equals orthometric height plus geoid undulation.
        if (Number.isFinite(undulation)) heights[index] = {
          latitude: point.latitude, longitude: point.longitude,
          height: sample.orthometricHeight + undulation, source: sample.source, resolution: sample.resolution
        };
      }
    });
    return heights;
  }

  function isRequest(body: unknown): body is { points: Point[] } {
    return validate('heightsRequest', body).length === 0;
  }

  const route: Route = {
    method: 'POST', path: /^\/map\/heights(?:\?.*)?$/,
    handle: ({ reply, requireKey, withJson }) => withJson(async body => {
      if (!isRequest(body)) return reply(400, { reasons: validate('heightsRequest', body) });
      const heights = await lookupHeights(body.points);
      requireKey();
      reply(200, { heights: heights.filter(height => height !== undefined) });
    })
  };
  return { lookupHeights, route };
}
