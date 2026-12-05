import { join } from 'node:path';
import { validate } from '@atlas/protocol';
import { readGeoidCorners, validateGeoidGrid } from '../../../shared/geoid-grid.ts';
import { geoidCell, sampleGeoid } from '../../../shared/map-geometry.ts';
import type { Route } from '../http/routing.ts';
import { withLocalGeoTiff } from './local-geotiff.ts';
import { finestTerrainTiles, mapterhornWins, mercator, terrariumHeight, tileResolution, tileSize, type Point, type ReadTerrainTile, type TerrainSample } from './terrain.ts';
import { mercatorLatitude } from '../../../shared/geodesy.ts';

type Height = Point & { height: number; source: string; resolution: number };

function tilePosition(position: ReturnType<typeof mercator>, zoom: number) {
  const scale = 2 ** zoom;
  const x = position.x * scale;
  const y = position.y * scale;
  const column = Math.floor(x);
  const row = Math.min(scale - 1, Math.floor(y));
  return { tile: { z: zoom, x: column, y: row }, x: x - column, y: y - row };
}

export function mapHeights(world: string, maxZoom: number, readTile: ReadTerrainTile,
  readDatasets: (points: readonly Point[]) => Promise<(TerrainSample | undefined)[]>) {
  // Retain input order and keep a slot for each unavailable sample for in-process callers.
  async function lookupHeights(points: readonly Point[]): Promise<(Height | undefined)[]> {
    const terrain = await readDatasets(points);
    const pending = new Set(points.flatMap((point, index) => Math.abs(point.latitude) <= mercatorLatitude
      ? [{ index, position: mercator(point) }]
      : []));
    function tilesAtZoom(zoom: number) {
      const samples = [...pending].flatMap(sample => {
        const downloaded = terrain[sample.index];
        if (downloaded && !mapterhornWins(zoom, downloaded.resolution, sample.position.scale)) {
          pending.delete(sample);
          return [];
        }
        return [{ sample, ...tilePosition(sample.position, zoom) }];
      });
      const tiles = Map.groupBy(samples, ({ tile }) => `${tile.x}/${tile.y}`);
      return Array.from(tiles.values(), value => ({ tile: value[0].tile, value }));
    }
    for await (const { tile, value: samples, pixels } of finestTerrainTiles(maxZoom, tilesAtZoom, readTile)) {
      for (const { sample, x, y } of samples) {
        const pixel = (Math.min(tileSize - 1, Math.floor(y * tileSize)) * tileSize + Math.floor(x * tileSize)) * 4;
        const orthometricHeight = terrariumHeight(pixels, pixel);
        if (orthometricHeight === undefined) continue;
        const resolution = tileResolution(tile.z) * sample.position.scale;
        terrain[sample.index] = { orthometricHeight, resolution, source: 'Mapterhorn' };
        pending.delete(sample);
      }
    }
    const heights = Array.from<Height | undefined>({ length: points.length });
    if (!terrain.some(Boolean)) return heights;

    await withLocalGeoTiff(join(world, 'geoid', 'egm2008.tif'), async tiff => {
      const grid = await tiff.getImage();
      validateGeoidGrid(grid);
      const geoidCorners = new Map<string, Awaited<ReturnType<typeof readGeoidCorners>>>();
      for (const [index, sample] of terrain.entries()) {
        if (!sample) continue;
        const point = points[index];
        const cell = geoidCell(point);
        const key = `${cell.column}/${cell.row}`;
        let corners = geoidCorners.get(key);
        if (!corners) {
          corners = await readGeoidCorners(grid, cell);
          geoidCorners.set(key, corners);
        }
        const undulation = sampleGeoid(cell, corners);
        // Ellipsoid height equals orthometric height plus geoid undulation. Mapterhorn mixes
        // national height references; Core treats it as EGM2008 like its Copernicus base (D302).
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
