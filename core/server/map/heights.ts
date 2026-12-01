import { constants } from 'node:fs';
import { open, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { validate } from '@atlas/protocol';
import { GeoTIFF, type GeoTIFFImage } from 'geotiff';
import sharp from 'sharp';
import type { Route } from '../http/routing.ts';
import { worldMaxZoom, worldTilePath } from './world-layer.ts';

type Point = { latitude: number; longitude: number };
type Height = Point & { height: number; source: string; resolution: number };
type ReadTile = (zoom: number, x: number, y: number) => Promise<Uint8Array | undefined>;

const mercatorLatitude = Math.atan(Math.sinh(Math.PI)) * 180 / Math.PI;
const equatorialCircumference = 2 * Math.PI * 6378137;
const tileSize = 512;
const gridColumns = 8640;
const gridRows = 4321;

function missingFile(error: unknown) {
  if (error instanceof Error && 'code' in error &&
    (error.code === 'ENOENT' || error.code === 'ENOTDIR' || error.code === 'EISDIR')) return undefined;
  throw error;
}

function mercator({ latitude, longitude }: Point) {
  const radians = latitude * Math.PI / 180;
  return {
    x: ((longitude + 180) / 360) % 1,
    y: Math.max(0, Math.min(1, (1 - Math.asinh(Math.tan(radians)) / Math.PI) / 2)),
    circumference: equatorialCircumference * Math.cos(radians)
  };
}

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
  readFile(worldTilePath(world, 'terrain', zoom, x, y)).catch(missingFile)) {
  // Retain input order and keep a slot for each unavailable sample for in-process callers.
  async function lookupHeights(points: readonly Point[]): Promise<(Height | undefined)[]> {
    const terrain = Array.from<{ orthometricHeight: number; resolution: number } | undefined>({ length: points.length });
    let pending = points.flatMap((point, index) => Math.abs(point.latitude) <= mercatorLatitude
      ? [{ index, position: mercator(point) }]
      : []);
    for (let zoom = maxZoom; zoom >= 0 && pending.length; zoom--) {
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
        const { data, info } = await sharp(bytes, { limitInputPixels: tileSize ** 2 }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        if (info.width !== tileSize || info.height !== tileSize) throw new Error('Unexpected Terrarium tile dimensions');
        for (const sample of samples) {
          const { x, y } = tilePosition(sample.position, zoom);
          const pixel = (Math.min(tileSize - 1, Math.floor(y * tileSize)) * tileSize + Math.floor(x * tileSize)) * 4;
          if (data[pixel + 3] === 0) {
            pending.push(sample);
            continue;
          }
          const orthometricHeight = data[pixel] * 256 + data[pixel + 1] + data[pixel + 2] / 256 - 32768;
          const resolution = sample.position.circumference / (2 ** zoom * tileSize);
          terrain[sample.index] = { orthometricHeight, resolution };
        }
      }
    }
    const heights = Array.from<Height | undefined>({ length: points.length });
    if (!terrain.some(Boolean)) return heights;

    const file = await open(join(world, 'geoid', 'egm2008.tif'), constants.O_RDONLY | constants.O_NONBLOCK).catch(missingFile);
    if (!file) return heights;
    try {
      const stat = await file.stat();
      if (!stat.isFile()) throw new Error('Expected an EGM2008 grid file');
      const tiff = await GeoTIFF.fromSource({
        fileSize: stat.size,
        close: () => file.close(),
        async fetchSlice({ offset, length }) {
          const data = new ArrayBuffer(Math.max(0, Math.min(length, stat.size - offset)));
          const { bytesRead } = await file.read(new Uint8Array(data), 0, data.byteLength, offset);
          return { offset, length: bytesRead, data: bytesRead === data.byteLength ? data : data.slice(0, bytesRead) };
        },
        fetch(slices) {
          return Promise.all(slices.map(slice => this.fetchSlice(slice).then(result => result.data)));
        }
      });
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
          height: sample.orthometricHeight + undulation, source: 'Mapterhorn', resolution: sample.resolution
        };
      }
      return heights;
    } finally {
      await file.close();
    }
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
