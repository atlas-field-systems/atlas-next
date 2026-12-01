import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { defaultSources, userAgent, type MapDataSources, type TileKind } from './world-layer.ts';

const compress = promisify(gzip);
const maxTileBytes = 8 * 1024 * 1024;

export function tileSource(overrides: Exclude<MapDataSources, false> | undefined, shutdown: AbortSignal) {
  const { vectorTileJson, terrainTiles } = { ...defaultSources, ...overrides };
  let vectorTemplate: { value: string; expires: number } | undefined;
  let pendingTemplate: Promise<string | undefined> | undefined;

  async function download(url: string) {
    const response = await fetch(url, {
      headers: { 'user-agent': userAgent }, signal: AbortSignal.any([shutdown, AbortSignal.timeout(5000)])
    });
    if (response.ok) return response;
    await response.body?.cancel();
  }

  async function loadTemplate() {
    const response = await download(vectorTileJson);
    if (!response) return;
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

  return async (kind: TileKind, z: number, x: number, y: number) => {
    try {
      const template = kind === 'vector' ? await vectorTiles() : terrainTiles;
      if (!template) return;
      const path = template.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
      const response = await download(new URL(path, vectorTileJson).href);
      if (!response?.body) return;
      const chunks: Uint8Array[] = [];
      let size = 0;
      for await (const chunk of response.body) {
        size += chunk.byteLength;
        if (size > maxTileBytes) return;
        chunks.push(chunk);
      }
      const bytes = Buffer.concat(chunks, size);
      if (!bytes.length) return;
      // Fetch decodes HTTP gzip. Also accept a .pbf already gzipped by the tile server.
      if (kind === 'vector') return bytes[0] === 0x1f && bytes[1] === 0x8b ? bytes : await compress(bytes);
      return bytes;
    } catch {
      // A disconnected source is expected when using Core offline.
      return;
    }
  };
}
