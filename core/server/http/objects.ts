import { fingerprint } from '../admin/api-keys.ts';
import type { Context, Route } from './routing.ts';
import { randomUUID } from 'node:crypto';
import { renameSync, mkdirSync, unlinkSync } from 'node:fs';
import { open } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';

interface ObjectRecord {
  type: 'object';
  objectId: string;
  name: string;
  size: number;
  timestamp: string;
  addedBy: string;
}

async function handleObject({ req, res, apiKey, requireKey, append, reply }: Context, dir: string, objects: Map<string, ObjectRecord>) {
  const url = new URL(req.url ?? '/', 'https://localhost');
  if (url.pathname === '/objects') {
    if (req.method !== 'POST') return res.writeHead(405).end();
    const name = url.searchParams.get('name');
    if (!name) return reply(400, undefined);
    mkdirSync(dir, { recursive: true });
    const objectId = randomUUID();
    const path = join(dir, objectId);
    const temporary = path + '.upload';
    const file = await open(temporary, 'wx');
    let published = false;
    let size: number;
    try {
      try {
        await file.writeFile(req);
        await file.sync();
        size = (await file.stat()).size;
      } finally { await file.close(); }
      requireKey();
      renameSync(temporary, path);
      published = true;
      const record: ObjectRecord = { type: 'object', objectId, name, size, timestamp: new Date().toISOString(),
        addedBy: fingerprint(apiKey) };
      append(record);
      objects.set(objectId, record);
    } catch (error) {
      try { unlinkSync(published ? path : temporary); } catch { /* Preserve the upload error. */ }
      throw error;
    }
    return reply(201, { objectId });
  }
  const match = /^\/objects\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})(\/file)?$/.exec(url.pathname);
  if (!match) return res.writeHead(404).end();
  const path = join(dir, match[1]);
  try {
    if (req.method === 'DELETE' && !match[2]) {
      const removed = path + '.deleted';
      renameSync(path, removed);
      try {
        append({ type: 'objectDeleted', objectId: match[1], timestamp: new Date().toISOString() });
      } catch (error) {
        renameSync(removed, path);
        throw error;
      }
      objects.delete(match[1]);
      unlinkSync(removed);
      return res.writeHead(204).end();
    }
    if (req.method !== 'GET' || !match[2]) return res.writeHead(405).end();
    const file = await open(path, 'r');
    try { requireKey(); } catch (error) { await file.close(); throw error; }
    res.writeHead(200, { 'content-type': 'application/octet-stream' });
    await pipeline(file.createReadStream(), res);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return res.writeHead(404).end();
    throw error;
  }
}

interface ObjectRoutes {
  routes: Route[];
  objects: ReadonlyMap<string, ObjectRecord>;
  recheck(active: (id: string) => boolean | undefined): void;
  disconnect(id: string): void;
}

export function objectRoutes(dataDir: string): ObjectRoutes {
  const dir = join(dataDir, 'objects');
  const objects = new Map<string, ObjectRecord>();
  // Open uploads and downloads, so revoking a key cuts both off at once.
  const transfers = new Map<ServerResponse, string>();
  const routes: Route[] = [{
    gatewayWrite: 'queued',
    method: 'POST',
    path: /^\/objects(?:\?|$)/,
    handle: transfer
  }, {
    path: /^\/objects(?:[/?]|$)/,
    handle: transfer
  }];
  async function transfer(context: Context) {
    const { res, apiKey } = context;
    transfers.set(res, fingerprint(apiKey));
    try { await handleObject(context, dir, objects); }
    finally { transfers.delete(res); }
  }
  return { routes, objects, recheck(active) {
    for (const [response, key] of transfers) if (active(key) === false) response.destroy();
  }, disconnect(id) {
    for (const [response, key] of transfers) if (key === id) response.destroy();
  } };
}
