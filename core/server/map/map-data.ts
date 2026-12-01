import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { Context, Route } from '../http/routing.ts';
import { mapHeights } from './heights.ts';
import { prepareOperatingArea } from './operating-area.ts';
import { terrainDatasets } from './terrain-datasets.ts';
import { maxTerrainZoom } from './terrain.ts';
import { tileCache } from './tile-cache.ts';
import { overzoomTile } from './tile-fallback.ts';
import { tileSource } from './tile-source.ts';
import { advertiseTileZooms, installWorldLayer, tileFormats, tileMaxZoom, worldMaxZoom, worldTilePath, type MapDataSources, type TileKind } from './world-layer.ts';

export type { MapDataSources } from './world-layer.ts';

const refreshAfter = 30 * 24 * 60 * 60 * 1000;

function openMapFile(path: string) {
  return open(path, constants.O_RDONLY | constants.O_NONBLOCK).catch((error: unknown) => {
    if (error instanceof Error && 'code' in error && ['ENOENT', 'ENOTDIR'].includes(String(error.code))) return;
    throw error;
  });
}

async function readMapFile(path: string) {
  const file = await openMapFile(path);
  if (!file) return;
  try {
    if ((await file.stat()).isFile()) return await file.readFile();
  } finally {
    await file.close();
  }
}

function sendBytes({ res, requireKey }: Context, bytes: Uint8Array, type: string, encoding?: string) {
  requireKey();
  if (encoding) res.setHeader('content-encoding', encoding);
  res.writeHead(200, { 'content-type': type, 'content-length': bytes.byteLength, 'cache-control': 'private, no-cache' }).end(bytes);
}

function byteRange(value: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value);
  if (!match || (!match[1] && !match[2]) || size === 0) return;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  if (start <= end) return { start, end };
}

async function sendFile({ req, res, reply, requireKey }: Context, path: string, type: string, ranges = false) {
  const file = await openMapFile(path);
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

function fontStack(segment: string) {
  try {
    const name = decodeURIComponent(segment);
    if (name && !/[\\/\0]/.test(name) && name !== '.' && name !== '..') return name;
  } catch { /* Invalid URL encoding. */ }
}

export function mapData(dataDir: string, sources: MapDataSources | undefined, diagnostic: Context['diagnostic'], cacheBytes: number,
  adminStatus: (session: string | undefined) => number) {
  const world = join(dataDir, 'map', 'world');
  const controller = new AbortController();
  const datasets = terrainDatasets(join(dataDir, 'map', 'terrain'), diagnostic, controller.signal);
  const cache = tileCache(join(dataDir, 'map', 'tile-cache.sqlite'), cacheBytes);
  const fetchTile = sources === false ? undefined : tileSource(sources, controller.signal);
  const pending = new Map<string, { reads: number; result: Promise<Uint8Array | undefined> }>();
  const tileId = (kind: TileKind, z: number, x: number, y: number) => `${kind}/${z}/${x}/${y}`;

  function readWorldTile(kind: TileKind, z: number, x: number, y: number) {
    if (z <= worldMaxZoom) return readMapFile(worldTilePath(world, kind, z, x, y));
  }

  // Heights can select the finest held tile without fetching or mistaking an overzoom for finer data.
  async function lookupTile(kind: TileKind, z: number, x: number, y: number) {
    return await readWorldTile(kind, z, x, y) ?? cache.get(tileId(kind, z, x, y))?.bytes;
  }

  const area = prepareOperatingArea({ cache, adminStatus, diagnostic, async prepareTile({ kind, z, x, y }, options, download) {
    if (options.signal.aborted) return 'failed';
    if (await lookupTile(kind, z, x, y)) return 'tile';
    if (!fetchTile || !download || options.signal.aborted) return 'failed';
    const result = await fetchTile(kind, z, x, y, options);
    if (result.kind === 'tile' && !options.signal.aborted)
      cache.put(tileId(kind, z, x, y), result.bytes, 0, true);
    return result.kind;
  } });

  async function requestedTile(kind: TileKind, z: number, x: number, y: number) {
    const worldTile = await readWorldTile(kind, z, x, y);
    if (worldTile) return worldTile;
    const id = tileId(kind, z, x, y);
    const held = cache.get(id);
    if (held) cache.recordRead(id);
    const position = { kind, z, x, y };
    if (!fetchTile || (held && (area.covers(position) || Date.now() - held.fetchedAt <= refreshAfter))) return held?.bytes;
    let request = pending.get(id);
    if (!request) {
      const download = { reads: 0, result: fetchTile(kind, z, x, y).then(result => {
        if (result.kind !== 'tile') return;
        if (!controller.signal.aborted) cache.put(id, result.bytes, download.reads, area.covers(position));
        return result.bytes;
      }).finally(() => pending.delete(id)) };
      request = download;
      pending.set(id, request);
    }
    request.reads++;
    return await request.result ?? held?.bytes;
  }

  async function fallbackTile(kind: TileKind, z: number, x: number, y: number) {
    for (let ancestor = z - 1; ancestor >= 0; ancestor--) {
      const scale = 2 ** (z - ancestor);
      const parent = { z: ancestor, x: Math.floor(x / scale), y: Math.floor(y / scale) };
      const bytes = await lookupTile(kind, parent.z, parent.x, parent.y);
      if (!bytes) continue;
      try {
        return { bytes: await overzoomTile(kind, bytes, parent, { z, x, y }), zoom: ancestor };
      } catch {
        // An unreadable ancestor cannot cover the request. Try the next held zoom.
      }
    }
  }

  async function baseTile(kind: TileKind, z: number, x: number, y: number) {
    const bytes = z <= tileMaxZoom[kind] ? await requestedTile(kind, z, x, y) : undefined;
    return bytes ? { bytes, zoom: z } : fallbackTile(kind, z, x, y);
  }

  const heights = mapHeights(world, tileMaxZoom.terrain, (z, x, y) => lookupTile('terrain', z, x, y), datasets.samples);
  const routes: Route[] = [
    ...area.routes,
    heights.route,
    { method: 'GET', path: /^\/map\/style\.json(?:\?.*)?$/,
      handle: async context => {
        const style = await readMapFile(join(world, 'style.json'));
        if (!style) return context.reply(404, {});
        sendBytes(context, await datasets.style(advertiseTileZooms(style)), 'application/json');
      } },
    { method: 'GET', path: /^\/map\/tiles\/(vector|terrain)\/(\d+)\/(\d+)\/(\d+)\.(pbf|webp)(?:\?.*)?$/,
      handle: async (context, [, kind, z, x, y, extension]) => {
        if (kind !== 'vector' && kind !== 'terrain') return context.reply(404, {});
        const format = tileFormats[kind];
        const [zoom, column, row] = [Number(z), Number(x), Number(y)];
        const maxZoom = kind === 'terrain' ? maxTerrainZoom : tileMaxZoom.vector;
        if (extension !== format.extension || zoom > maxZoom || column >= 2 ** zoom || row >= 2 ** zoom)
          return context.reply(404, {});
        const bytes = kind === 'terrain'
          ? await datasets.render({ z: zoom, x: column, y: row }, () => baseTile(kind, zoom, column, row))
          : (await baseTile(kind, zoom, column, row))?.bytes;
        if (!bytes) return context.reply(404, {});
        sendBytes(context, bytes, format.type, kind === 'vector' ? 'gzip' : undefined);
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
      handle: context => sendFile(context, join(world, 'geoid', 'egm2008.tif'), 'image/tiff', true) }
  ];
  return {
    lookupTile,
    routes,
    lookupHeights: heights.lookupHeights,
    start() {
      area.start();
      datasets.start();
      if (sources === false) return;
      void installWorldLayer(world, sources, controller.signal).catch(error => {
        if (!controller.signal.aborted) diagnostic('Could not install the map world layer: ' + String(error));
      });
    },
    close() {
      area.close();
      controller.abort();
      cache.close();
    }
  };
}
