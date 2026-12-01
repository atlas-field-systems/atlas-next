import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { defaultSources, userAgent, type MapDataSources, type TileKind } from './world-layer.ts';

const compress = promisify(gzip);
const maxTileBytes = 8 * 1024 * 1024;

export type TileDownload = { kind: 'tile'; bytes: Uint8Array } | { kind: 'missing' | 'failed' | 'budget' };
export type TileDownloadOptions = { signal: AbortSignal; budget?: { remaining: number } };

export function tileSource(overrides: Exclude<MapDataSources, false> | undefined, shutdown: AbortSignal) {
  const { vectorTileJson, terrainTiles } = { ...defaultSources, ...overrides };
  let vectorTemplate: { value: string; expires: number } | undefined;
  let pendingTemplate: Promise<string | undefined> | undefined;

  async function download(url: string, options?: TileDownloadOptions) {
    const response = await fetch(url, {
      headers: { 'user-agent': userAgent, ...(options?.budget && { 'accept-encoding': 'identity' }) },
      signal: AbortSignal.any([shutdown, options?.signal ?? shutdown, AbortSignal.timeout(5000)])
    });
    if (response.ok) return response;
    await response.body?.cancel();
    return response;
  }

  async function loadTemplate() {
    const response = await download(vectorTileJson);
    if (!response.ok) return;
    const data: unknown = await response.json();
    if (!data || typeof data !== 'object' || !('tiles' in data) || !Array.isArray(data.tiles)) return;
    const template: unknown = data.tiles[0];
    if (typeof template !== 'string' || !template.includes('{z}/{x}/{y}')) return;
    vectorTemplate = { value: template, expires: Date.now() + 60 * 60 * 1000 };
    return template;
  }

  function vectorTiles() {
    if (vectorTemplate && vectorTemplate.expires > Date.now()) return vectorTemplate.value;
    return pendingTemplate ??= loadTemplate().finally(() => { pendingTemplate = undefined; });
  }

  return async (kind: TileKind, z: number, x: number, y: number, options?: TileDownloadOptions): Promise<TileDownload> => {
    try {
      const budget = options?.budget;
      if (budget && budget.remaining <= 0) return { kind: 'budget' };
      const template = kind === 'vector' ? await vectorTiles() : terrainTiles;
      if (!template) return { kind: 'failed' };
      const path = template.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
      const response = await download(new URL(path, vectorTileJson).href, options);
      if ([204, 404, 410].includes(response.status)) return { kind: 'missing' };
      if (!response.ok || !response.body) return { kind: 'failed' };
      // Reserve the declared payload before reading it. Chunked bodies also count against the same budget.
      const allowance = budget?.remaining ?? Infinity;
      const declared = Number(response.headers.get('content-length'));
      if (declared > allowance) {
        if (budget) budget.remaining = 0;
        await response.body.cancel();
        return { kind: 'budget' };
      }
      if (budget) budget.remaining -= declared;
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
    }
  };
}
