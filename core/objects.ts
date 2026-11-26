import { fingerprint } from './api-keys.ts';
import type { Route } from './routing.ts';
import { createHash, randomUUID } from 'node:crypto';
import { renameSync, mkdirSync, unlinkSync } from 'node:fs';
import { open } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';

export async function handleObject(req: IncomingMessage, res: ServerResponse, dataDir: string, apiKey: string, requireKey: () => void, log: (event: object) => void) {
  const url = new URL(req.url ?? '/', 'https://localhost');
  const dir = join(dataDir, 'objects');
  if (url.pathname === '/objects') {
    if (req.method !== 'POST') return res.writeHead(405).end();
    const name = url.searchParams.get('name');
    if (!name) return res.writeHead(400).end();
    mkdirSync(dir, { recursive: true });
    const objectId = randomUUID();
    const path = join(dir, objectId);
    const temporary = path + '.upload';
    const file = await open(temporary, 'wx');
    let published = false;
    try {
      try {
        await file.writeFile(req);
        await file.sync();
        const { size } = await file.stat();
        requireKey();
        renameSync(temporary, path);
        published = true;
        log({ type: 'object', objectId, name, size, timestamp: new Date().toISOString(),
          addedBy: createHash('sha256').update(apiKey).digest('hex') });
      } finally { await file.close(); }
    } catch (error) {
      try { unlinkSync(published ? path : temporary); } catch { /* Preserve the upload error. */ }
      throw error;
    }
    return res.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify({ objectId }));
  }
  const match = /^\/objects\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/.exec(url.pathname);
  if (!match) return res.writeHead(404).end();
  const path = join(dir, match[1]);
  try {
    if (req.method === 'DELETE') {
      const removed = path + '.deleted';
      renameSync(path, removed);
      try {
        log({ type: 'objectDeleted', objectId: match[1], timestamp: new Date().toISOString() });
      } catch (error) {
        renameSync(removed, path);
        throw error;
      }
      unlinkSync(removed);
      return res.writeHead(204).end();
    }
    if (req.method !== 'GET') return res.writeHead(405).end();
    const file = await open(path, 'r');
    try { requireKey(); } catch (error) { await file.close(); throw error; }
    res.writeHead(200, { 'content-type': 'application/octet-stream' });
    await pipeline(file.createReadStream(), res);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return res.writeHead(404).end();
    throw error;
  }
}

export function objectRoutes(dataDir: string) {
  // Open uploads and downloads, so revoking a key cuts both off at once.
  const transfers = new Map<ServerResponse, string>();
  const routes: Route[] = [{
    path: /^\/objects(?:[/?]|$)/,
    async handle({ req, res, apiKey, requireKey, append }) {
      transfers.set(res, fingerprint(apiKey));
      try { await handleObject(req, res, dataDir, apiKey, requireKey, append); }
      finally { transfers.delete(res); }
    }
  }];
  return { routes, recheck(active: (id: string) => boolean | undefined) {
    for (const [response, key] of transfers) if (active(key) === false) response.destroy();
  }, disconnect(id: string) {
    for (const [response, key] of transfers) if (key === id) response.destroy();
  } };
}
