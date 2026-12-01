import { constants } from 'node:fs';
import { open, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { Context, Route } from '../http/routing.ts';
import { mapHeights } from './heights.ts';
import { missingFile } from './local-geotiff.ts';
import { terrainDatasets } from './terrain-datasets.ts';
import { maxTerrainZoom, overzoomTerrain, type TerrainTile } from './terrain.ts';
import { installWorldLayer, tileFormats, worldMaxZoom, worldTilePath, type MapDataSources } from './world-layer.ts';

export type { MapDataSources } from './world-layer.ts';

function byteRange(value: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value);
  if (!match || (!match[1] && !match[2]) || size === 0) return;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  if (start <= end) return { start, end };
}

async function sendFile({ req, res, reply, requireKey }: Context, path: string, type: string, encoding?: string, ranges = false) {
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK).catch((error: unknown) => {
    if (error instanceof Error && 'code' in error && ['ENOENT', 'ENOTDIR'].includes(String(error.code))) return;
    throw error;
  });
  if (!file) return reply(404, {});
  try {
    const stat = await file.stat();
    if (!stat.isFile()) return reply(404, {});
    const { size } = stat;
    const range = ranges && req.headers.range;
    const bytes = range ? byteRange(range, size) : undefined;
    requireKey();
    if (ranges) res.setHeader('accept-ranges', 'bytes');
    if (range && !bytes) {
      res.setHeader('content-range', 'bytes */' + size);
      return reply(416, {});
    }
    if (bytes) res.setHeader('content-range', `bytes ${bytes.start}-${bytes.end}/${size}`);
    if (encoding) res.setHeader('content-encoding', encoding);
    res.writeHead(bytes ? 206 : 200, {
      'content-type': type,
      'content-length': bytes ? bytes.end - bytes.start + 1 : size,
      'cache-control': 'private, no-cache'
    });
    await pipeline(file.createReadStream(bytes), res);
  } finally {
    await file.close();
  }
}

function sendBytes({ res, requireKey }: Context, bytes: Uint8Array, type: string) {
  requireKey();
  res.writeHead(200, {
    'content-type': type, 'content-length': bytes.byteLength, 'cache-control': 'private, no-cache'
  }).end(bytes);
}

function fontStack(segment: string) {
  try {
    const name = decodeURIComponent(segment);
    if (name && !/[\\/\0]/.test(name) && name !== '.' && name !== '..') return name;
  } catch { /* Invalid URL encoding. */ }
}

export function mapData(dataDir: string, sources: MapDataSources | undefined, diagnostic: Context['diagnostic']) {
  const world = join(dataDir, 'map', 'world');
  const controller = new AbortController();
  const datasets = terrainDatasets(join(dataDir, 'map', 'terrain'), diagnostic, controller.signal);
  const heights = mapHeights(world, undefined, undefined, datasets.samples);
  async function worldTerrain(tile: TerrainTile) {
    for (let zoom = Math.min(tile.z, worldMaxZoom); zoom >= 0; zoom--) {
      const scale = 2 ** (tile.z - zoom);
      const parent = { z: zoom, x: Math.floor(tile.x / scale), y: Math.floor(tile.y / scale) };
      const bytes = await readFile(worldTilePath(world, 'terrain', zoom, parent.x, parent.y)).catch(missingFile);
      if (!bytes) continue;
      if (zoom === tile.z) return { bytes, zoom };
      const overzoomed = await overzoomTerrain(bytes, parent, tile).catch(() => undefined);
      if (overzoomed) return { bytes: overzoomed, zoom };
    }
  }

  const routes: Route[] = [
    heights.route,
    { method: 'GET', path: /^\/map\/style\.json(?:\?.*)?$/,
      handle: async context => {
        const style = await readFile(join(world, 'style.json')).catch(missingFile);
        if (!style) return context.reply(404, {});
        sendBytes(context, await datasets.style(style), 'application/json');
      } },
    { method: 'GET', path: /^\/map\/tiles\/(vector|terrain)\/(\d+)\/(\d+)\/(\d+)\.(pbf|webp)(?:\?.*)?$/,
      handle: async (context, [, kind, z, x, y, extension]) => {
        if (kind !== 'vector' && kind !== 'terrain') return context.reply(404, {});
        const format = tileFormats[kind];
        const tile = { z: Number(z), x: Number(x), y: Number(y) };
        const maxZoom = kind === 'terrain' ? maxTerrainZoom : worldMaxZoom;
        if (extension !== format.extension || tile.z > maxZoom || tile.x >= 2 ** tile.z || tile.y >= 2 ** tile.z)
          return context.reply(404, {});
        const path = worldTilePath(world, kind, tile.z, tile.x, tile.y);
        if (kind === 'vector') return sendFile(context, path, format.type, 'gzip');
        const bytes = await datasets.render(tile, () => worldTerrain(tile));
        if (!bytes) return context.reply(404, {});
        sendBytes(context, bytes, format.type);
      } },
    { method: 'GET', path: /^\/map\/fonts\/([^/?]+)\/(\d+-\d+\.pbf)(?:\?.*)?$/,
      handle: (context, [, segment, file]) => {
        const font = fontStack(segment);
        if (!font) return context.reply(404, {});
        return sendFile(context, join(world, 'fonts', font, file), 'application/x-protobuf');
      } },
    { method: 'GET', path: /^\/map\/sprites\/(ofm(?:@2x)?\.(png|json))(?:\?.*)?$/,
      handle: (context, [, file, extension]) => sendFile(context, join(world, 'sprites', file),
        extension === 'png' ? 'image/png' : 'application/json') },
    { method: 'GET', path: /^\/map\/geoid\/egm2008\.tif(?:\?.*)?$/,
      handle: context => sendFile(context, join(world, 'geoid', 'egm2008.tif'), 'image/tiff', undefined, true) }
  ];
  return {
    routes,
    lookupHeights: heights.lookupHeights,
    start() {
      datasets.start();
      if (sources === false) return;
      void installWorldLayer(world, sources, controller.signal).catch(error => {
        if (!controller.signal.aborted) diagnostic('Could not install the map world layer: ' + String(error));
      });
    },
    close: () => controller.abort()
  };
}
