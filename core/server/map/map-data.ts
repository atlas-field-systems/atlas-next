import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { Context, Route } from '../http/routing.ts';
import { mapHeights } from './heights.ts';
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

function fontStack(segment: string) {
  try {
    const name = decodeURIComponent(segment);
    if (name && !/[\\/\0]/.test(name) && name !== '.' && name !== '..') return name;
  } catch { /* Invalid URL encoding. */ }
}

export function mapData(dataDir: string, sources: MapDataSources | undefined, diagnostic: Context['diagnostic']) {
  const world = join(dataDir, 'map', 'world');
  const heights = mapHeights(world);
  const controller = new AbortController();
  const routes: Route[] = [
    heights.route,
    { method: 'GET', path: /^\/map\/style\.json(?:\?.*)?$/,
      handle: context => sendFile(context, join(world, 'style.json'), 'application/json') },
    { method: 'GET', path: /^\/map\/tiles\/(vector|terrain)\/(\d+)\/(\d+)\/(\d+)\.(pbf|webp)(?:\?.*)?$/,
      handle: (context, [, kind, z, x, y, extension]) => {
        if (kind !== 'vector' && kind !== 'terrain') return context.reply(404, {});
        const format = tileFormats[kind];
        const zoom = Number(z);
        if (extension !== format.extension || zoom > worldMaxZoom || Number(x) >= 2 ** zoom || Number(y) >= 2 ** zoom)
          return context.reply(404, {});
        const tile = worldTilePath(world, kind, zoom, Number(x), Number(y));
        return sendFile(context, tile, format.type, kind === 'vector' ? 'gzip' : undefined);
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
      if (sources === false) return;
      void installWorldLayer(world, sources, controller.signal).catch(error => {
        if (!controller.signal.aborted) diagnostic('Could not install the map world layer: ' + String(error));
      });
    },
    close: () => controller.abort()
  };
}
