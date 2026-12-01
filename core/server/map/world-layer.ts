import { createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Compression, ResolvedValueCache, TileType, tileIdToZxy, zxyToTileId, type Entry, type Source } from 'pmtiles';
import { extract } from 'tar';
import type { TileCoordinate } from './tile-coordinate.ts';
import { isMapStyle } from '../../../shared/map-style.ts';

export const worldMaxZoom = 6;
export const tileFormats = {
  vector: { extension: 'pbf', type: 'application/vnd.mapbox-vector-tile', archiveType: TileType.Mvt, compression: Compression.Gzip },
  terrain: { extension: 'webp', type: 'image/webp', archiveType: TileType.Webp, compression: Compression.None }
};

export type TileKind = keyof typeof tileFormats;
export const tileMaxZoom = { vector: 14, terrain: 18 } satisfies Record<TileKind, number>;
export const worldTilePath = (world: string, kind: TileKind, { z, x, y }: TileCoordinate) =>
  join(world, 'tiles', kind, String(z), String(x), y + '.' + tileFormats[kind].extension);

export const defaultSources = {
  vectorIndex: 'https://btrfs.openfreemap.com/files.txt',
  vectorTileJson: 'https://tiles.openfreemap.org/planet',
  terrainArchive: 'https://download.mapterhorn.com/planet.pmtiles',
  terrainTiles: 'https://tiles.mapterhorn.com/{z}/{x}/{y}.webp',
  terrainTileJson: 'https://tiles.mapterhorn.com/tilejson.json',
  style: 'https://tiles.openfreemap.org/styles/liberty',
  fonts: 'https://assets.openfreemap.com/fonts/ofm.tar.gz',
  sprites: 'https://assets.openfreemap.com/sprites/ofm_f384.tar.gz',
  geoid: 'https://cdn.proj.org/us_nga_egm08_25.tif'
};

export type MapDataSources = Partial<typeof defaultSources> | false;
export const userAgent = 'Atlas-Core/1 (https://github.com/atlas-field-systems/atlas-next)';
const maxReadBytes = 8 * 1024 * 1024;
const firstHigherTileId = zxyToTileId(worldMaxZoom + 1, 0, 0);

async function download(url: string, signal: AbortSignal, headers: Record<string, string> = {}) {
  const response = await fetch(url, {
    headers: { 'user-agent': userAgent, ...headers },
    signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)])
  });
  if (response.ok && response.body) return response;
  await response.body?.cancel();
  throw new Error(`HTTP ${response.status} downloading ${url}`);
}

function rangeSource(url: string, signal: AbortSignal): Source {
  return {
    getKey: () => url,
    async getBytes(offset, length, requestSignal, etag) {
      const response = await download(url, requestSignal ? AbortSignal.any([signal, requestSignal]) : signal, {
        range: `bytes=${offset}-${offset + length - 1}`, 'accept-encoding': 'identity'
      });
      const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get('content-range') ?? '');
      const end = range && Math.min(offset + length, Number(range[3])) - 1;
      const tag = response.headers.get('etag') ?? undefined;
      if (response.status !== 206 || !range || Number(range[1]) !== offset || Number(range[2]) !== end ||
        (etag && etag !== tag) || (offset !== 0 && end !== offset + length - 1)) {
        await response.body?.cancel();
        throw new Error(`Unexpected PMTiles range response from ${url}`);
      }
      const data = await response.arrayBuffer();
      if (data.byteLength !== end - offset + 1) throw new Error(`Incomplete PMTiles range from ${url}`);
      return { data, etag: tag };
    }
  };
}

async function extractTiles(url: string, world: string, kind: TileKind, signal: AbortSignal) {
  const source = rangeSource(url, signal);
  const cache = new ResolvedValueCache();
  const header = await cache.getHeader(source);
  const { archiveType, compression } = tileFormats[kind];
  if (header.tileType !== archiveType || header.tileCompression !== compression)
    throw new Error(`Unexpected ${kind} format in ${url}`);

  const tiles: Entry[] = [];
  async function readDirectory(offset: number, length: number, depth: number) {
    if (depth > 3) throw new Error(`Too many levels in the PMTiles directory from ${url}`);
    const entries = await cache.getDirectory(source, offset, length, header, signal);
    for (const entry of entries) {
      if (entry.tileId >= firstHigherTileId) break;
      if (entry.runLength === 0) await readDirectory(header.leafDirectoryOffset + entry.offset, entry.length, depth + 1);
      else tiles.push(entry);
    }
  }
  await readDirectory(header.rootDirectoryOffset, header.rootDirectoryLength, 0);
  if (!tiles.length) throw new Error(`No world layer tiles found in ${url}`);

  // Read contiguous blobs together and reuse the bytes for PMTiles runs and shared blobs.
  tiles.sort((a, b) => a.offset - b.offset);
  for (let i = 0; i < tiles.length;) {
    signal.throwIfAborted();
    const start = tiles[i].offset;
    let end = start + tiles[i].length;
    let next = i + 1;
    while (next < tiles.length) {
      const entry = tiles[next];
      const entryEnd = entry.offset + entry.length;
      if (entry.offset > end || entryEnd > start + maxReadBytes) break;
      end = Math.max(end, entryEnd);
      next++;
    }
    const { data } = await source.getBytes(header.tileDataOffset + start, end - start, signal, header.etag);
    for (; i < next; i++) {
      const { tileId, runLength, offset, length } = tiles[i];
      const bytes = new Uint8Array(data, offset - start, length);
      for (let id = tileId; id < Math.min(tileId + runLength, firstHigherTileId); id++) {
        const [z, x, y] = tileIdToZxy(id);
        const file = worldTilePath(world, kind, { z, x, y });
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, bytes, { signal });
      }
    }
  }
}

async function latestVectorArchive(index: string, signal: AbortSignal) {
  const listing = await (await download(index, signal)).text();
  const archive = listing.split(/\r?\n/).filter(path => /^areas\/planet\/\d{8}_\d{6}_pt\/tiles\.pmtiles$/.test(path)).sort().at(-1);
  if (!archive) throw new Error('No OpenFreeMap planet archive in ' + index);
  return new URL(archive, index).href;
}

async function downloadAssets(url: string, destination: string, include: RegExp, signal: AbortSignal) {
  await mkdir(destination, { recursive: true });
  const response = await download(url, signal);
  if (!response.body) throw new Error('Missing archive at ' + url);
  await pipeline(response.body, extract({
    cwd: destination,
    strip: 1,
    strict: true,
    filter: (path, entry) => 'type' in entry && entry.type === 'File' && include.test(path)
  }), { signal });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readWorldStyle(bytes: Buffer) {
  const style: unknown = JSON.parse(bytes.toString());
  if (!isMapStyle(style)) throw new Error('Expected a MapLibre style v8');
  const { openmaptiles, terrain } = style.sources;
  // Styles copied from the original world layer can still advertise just its own zooms.
  for (const [kind, source] of [['vector', openmaptiles], ['terrain', terrain]] as const) {
    if ((source?.type === 'vector' || source?.type === 'raster-dem') && source.maxzoom === worldMaxZoom)
      source.maxzoom = tileMaxZoom[kind];
  }
  return style;
}

async function downloadStyle(url: string, signal: AbortSignal) {
  const liberty: unknown = await (await download(url, signal)).json();
  if (!isRecord(liberty) || liberty.version !== 8 || !Array.isArray(liberty.layers) ||
    !isRecord(liberty.sources) || !isRecord(liberty.sources.openmaptiles)) throw new Error('Expected OpenFreeMap Liberty style');
  const layers: unknown[] = liberty.layers;
  if (!layers.every((layer): layer is Record<string, unknown> => isRecord(layer) && typeof layer.id === 'string' && typeof layer.type === 'string' &&
    (layer.source === undefined || layer.source === 'openmaptiles' || layer.source === 'ne2_shaded')))
    throw new Error('Unexpected layer in OpenFreeMap Liberty style');
  const style = {
    version: 8,
    sources: {
      openmaptiles: {
        type: 'vector', tiles: ['/map/tiles/vector/{z}/{x}/{y}.pbf'], maxzoom: tileMaxZoom.vector,
        attribution: '<a href="https://openfreemap.org">OpenFreeMap</a> <a href="https://www.openmaptiles.org/">© OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
      },
      terrain: {
        type: 'raster-dem', tiles: ['/map/tiles/terrain/{z}/{x}/{y}.webp'], maxzoom: tileMaxZoom.terrain, tileSize: 512, encoding: 'terrarium',
        attribution: '<a href="https://mapterhorn.com/attribution">© Mapterhorn</a>'
      }
    },
    glyphs: '/map/fonts/{fontstack}/{range}.pbf',
    sprite: '/map/sprites/ofm',
    layers: layers.filter(layer => layer.source !== 'ne2_shaded')
  };
  if (!isMapStyle(style)) throw new Error('Expected a MapLibre style v8');
  return style;
}

export async function installWorldLayer(world: string, overrides: Exclude<MapDataSources, false> | undefined, signal: AbortSignal) {
  const installed = await stat(world).catch((error: unknown) => {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return;
    throw error;
  });
  if (installed?.isDirectory()) return;
  const sources = { ...defaultSources, ...overrides };
  await mkdir(dirname(world), { recursive: true });
  const staging = await mkdtemp(join(dirname(world), '.world-'));
  const controller = new AbortController();
  const work = AbortSignal.any([signal, controller.signal]);
  try {
    const geoid = join(staging, 'geoid');
    const jobs = [
      latestVectorArchive(sources.vectorIndex, work).then(url => extractTiles(url, staging, 'vector', work)),
      extractTiles(sources.terrainArchive, staging, 'terrain', work),
      downloadAssets(sources.fonts, join(staging, 'fonts'), /^ofm\/[^/]+\/\d+-\d+\.pbf$/, work),
      downloadAssets(sources.sprites, join(staging, 'sprites'), /^ofm_f384\/ofm(?:@2x)?\.(json|png)$/, work),
      mkdir(geoid).then(async () => {
        const response = await download(sources.geoid, work);
        if (!response.body) throw new Error('Missing EGM2008 grid');
        await pipeline(response.body, createWriteStream(join(geoid, 'egm2008.tif')), { signal: work });
      }),
      downloadStyle(sources.style, work).then(style => writeFile(join(staging, 'style.json'), JSON.stringify(style), { signal: work }))
    ];
    try {
      await Promise.all(jobs);
    } catch (error) {
      controller.abort();
      await Promise.allSettled(jobs);
      throw error;
    }
    signal.throwIfAborted();
    await rename(staging, world);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
