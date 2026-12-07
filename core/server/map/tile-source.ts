import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import type { TileCoordinate } from './tile-coordinate.ts';
import { defaultSources, tileMaxZoom, userAgent, type MapDataSources, type TileKind } from './world-layer.ts';

const compress = promisify(gzip);
const maxTileBytes = 8 * 1024 * 1024;

export type TileDownload = { kind: 'tile'; bytes: Uint8Array } | { kind: 'missing' | 'failed' | 'budget' };
export type TileDownloadOptions = { signal: AbortSignal; budget?: { remaining: number; checkpoint: (remaining: number) => void } };

// max-lines: 106
export function tileSource(overrides: Exclude<MapDataSources, false> | undefined, shutdown: AbortSignal) {
  const { vectorTileJson, terrainTiles, terrainTileJson } = { ...defaultSources, ...overrides };
  let vectorTemplate: { template: string; maxZoom: number; expires: number } | undefined;
  let pendingTemplate: Promise<typeof vectorTemplate> | undefined;

  async function download(url: string, options?: TileDownloadOptions) {
    const response = await fetch(url, {
      headers: { 'user-agent': userAgent, ...(options?.budget && { 'accept-encoding': 'identity' }) },
      signal: AbortSignal.any([shutdown, options?.signal ?? shutdown, AbortSignal.timeout(5000)])
    });
    if (response.ok) return response;
    await response.body?.cancel();
    return response;
  }

  async function tileJson(url: string, options?: TileDownloadOptions) {
    const response = await download(url, options);
    if (!response.ok) return;
    const data: unknown = await response.json();
    if (data && typeof data === 'object') return data;
  }

  function declaredMaxZoom(data: object | undefined, kind: TileKind) {
    const maxzoom = data && 'maxzoom' in data ? data.maxzoom : undefined;
    const supported = tileMaxZoom[kind];
    return typeof maxzoom === 'number' && Number.isInteger(maxzoom) && maxzoom >= 0 ? Math.min(maxzoom, supported) : supported;
  }

  async function loadTemplate() {
    const data = await tileJson(vectorTileJson);
    if (!data || !('tiles' in data) || !Array.isArray(data.tiles)) return;
    const template: unknown = data.tiles[0];
    if (typeof template !== 'string' || !template.includes('{z}/{x}/{y}')) return;
    vectorTemplate = { template, maxZoom: declaredMaxZoom(data, 'vector'), expires: Date.now() + 60 * 60 * 1000 };
    return vectorTemplate;
  }

  function vectorTiles() {
    if (vectorTemplate && vectorTemplate.expires > Date.now()) return vectorTemplate;
    return pendingTemplate ??= loadTemplate().finally(() => { pendingTemplate = undefined; });
  }

  async function maxZoom(kind: TileKind, signal: AbortSignal) {
    try {
      if (kind === 'vector') return (await vectorTiles())?.maxZoom ?? tileMaxZoom.vector;
      // Mapterhorn's TileJSON may omit maxzoom. In that case use Core's supported zoom range.
      return declaredMaxZoom(await tileJson(terrainTileJson, { signal }), kind);
    } catch {
      return tileMaxZoom[kind];
    }
  }

  async function fetchTile(kind: TileKind, { z, x, y }: TileCoordinate, options?: TileDownloadOptions): Promise<TileDownload> {
    const budget = options?.budget;
    let reserved: number | undefined;
    try {
      if (budget && budget.remaining <= 0) return { kind: 'budget' };
      const vector = kind === 'vector' ? await vectorTiles() : undefined;
      if (vector && z > vector.maxZoom) return { kind: 'missing' };
      const template = kind === 'vector' ? vector?.template : terrainTiles;
      if (!template) return { kind: 'failed' };
      const path = template.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
      const response = await download(new URL(path, vectorTileJson).href, options);
      if ([204, 404, 410].includes(response.status)) return { kind: 'missing' };
      if (!response.ok || !response.body) return { kind: 'failed' };
      // Reserve the declared payload before reading it. Chunked bodies also count against the same budget.
      const allowance = budget?.remaining ?? Infinity;
      const declared = Number(response.headers.get('content-length'));
      if (declared > allowance) {
        if (budget) {
          budget.remaining = 0;
          budget.checkpoint(0);
        }
        await response.body.cancel();
        return { kind: 'budget' };
      }
      if (budget) {
        // A restart can interrupt a response. Reserve its declared size, or one tile for a chunked response.
        reserved = Math.max(0, allowance - (declared || maxTileBytes));
        budget.checkpoint(reserved);
        budget.remaining -= declared;
      }
      const chunks: Uint8Array[] = [];
      let size = 0;
      for await (const chunk of response.body) {
        const counted = Math.max(size, declared);
        size += chunk.byteLength;
        if (budget) budget.remaining = Math.max(0, budget.remaining - (Math.max(size, declared) - counted));
        if (size > allowance) return { kind: 'budget' };
        if (size > maxTileBytes) return { kind: 'failed' };
        chunks.push(chunk);
      }
      const bytes = Buffer.concat(chunks, size);
      if (!bytes.length) return { kind: 'missing' };
      // Fetch decodes HTTP gzip. Also accept a .pbf already gzipped by the tile server.
      return { kind: 'tile', bytes: kind === 'vector' && !(bytes[0] === 0x1f && bytes[1] === 0x8b) ? await compress(bytes) : bytes };
    } catch {
      // A disconnected source is expected when using Core offline.
      return { kind: 'failed' };
    } finally {
      if (budget && reserved !== undefined && reserved !== budget.remaining)
        budget.checkpoint(budget.remaining);
    }
  }
  return { fetchTile, maxZoom };
}
