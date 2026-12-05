import { fingerprint } from '../admin/api-keys.ts';
import type { Context, Route } from './routing.ts';
import { isObjectId } from '@atlas/protocol';
import type { IssueId } from '../ids.ts';
import { mkdirSync, unlinkSync } from 'node:fs';
import { renameDurable } from '../../../shared/atomic-file.ts';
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

type IdentifyPlugin = (header: string | string[] | undefined) => string | undefined;

async function handleObject({ req, res, apiKey, gatewayId, requireKey, append, reply, diagnostic }: Context,
  dir: string, objects: Map<string, ObjectRecord>, identifyPlugin: IdentifyPlugin, issueId: IssueId) {
  // Classify the same raw path as the dispatcher before interpreting the query.
  const target = req.url ?? '/';
  const [pathname] = target.split('?', 1);
  if (pathname === '/objects') {
    if (req.method !== 'POST') return reply(405, {});
    const name = new URL(target, 'https://localhost').searchParams.get('name');
    if (!name) return reply(400, undefined);
    const pluginId = identifyPlugin(req.headers['atlas-plugin-id']);
    mkdirSync(dir, { recursive: true });
    const objectId = issueId('O');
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
      renameDurable(temporary, path);
      published = true;
      const record: ObjectRecord = { type: 'object', objectId, name, size, timestamp: new Date().toISOString(),
        addedBy: gatewayId ?? pluginId ?? fingerprint(apiKey) };
      append(record);
      objects.set(objectId, record);
    } catch (error) {
      try { unlinkSync(published ? path : temporary); } catch { /* Preserve the upload error. */ }
      throw error;
    }
    return reply(201, { objectId });
  }
  const match = /^\/objects\/([^/]+)(\/file)?$/.exec(pathname);
  if (!match || !isObjectId(match[1])) return reply(404, {});
  const path = join(dir, match[1]);
  try {
    if (req.method === 'DELETE' && !match[2]) {
      const removed = path + '.deleted';
      renameDurable(path, removed);
      try {
        append({ type: 'objectDeleted', objectId: match[1], timestamp: new Date().toISOString() });
      } catch (error) {
        renameDurable(removed, path);
        throw error;
      }
      objects.delete(match[1]);
      try { unlinkSync(removed); }
      catch (error) { diagnostic('Could not remove deleted Object ' + match[1] + ': ' + String(error)); }
      return reply(204, undefined);
    }
    if (req.method !== 'GET' || !match[2]) return reply(405, {});
    const file = await open(path, 'r');
    try { requireKey(); } catch (error) { await file.close(); throw error; }
    res.writeHead(200, { 'content-type': 'application/octet-stream' });
    await pipeline(file.createReadStream(), res);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return reply(404, {});
    throw error;
  }
}

interface ObjectRoutes {
  routes: Route[];
  objects: ReadonlyMap<string, ObjectRecord>;
  recheck(active: (id: string) => boolean | undefined): void;
  disconnect(id: string): void;
}

export function objectRoutes(dataDir: string, identifyPlugin: IdentifyPlugin, issueId: IssueId): ObjectRoutes {
  const dir = join(dataDir, 'objects');
  const objects = new Map<string, ObjectRecord>();
  // Open uploads and downloads, so revoking a key cuts both off at once.
  const transfers = new Map<ServerResponse, string>();
  const routes: Route[] = [{
    gatewayWrite: 'queued',
    method: 'POST',
    path: /^\/objects(?:\?|$)/,
    checkHeaders({ req, gatewayId }) {
      const pluginHeader = req.headers['atlas-plugin-id'];
      if (pluginHeader === undefined) return;
      if (gatewayId) return { status: 400, body: { error: 'Send only one program ID' } };
      if (!identifyPlugin(pluginHeader)) return { status: 404, body: { error: 'Unknown Plugin' } };
    },
    handle: transfer
  }, {
    path: /^\/objects(?:[/?]|$)/,
    handle: transfer
  }];
  async function transfer(context: Context) {
    const { res, apiKey } = context;
    transfers.set(res, fingerprint(apiKey));
    try { await handleObject(context, dir, objects, identifyPlugin, issueId); }
    finally { transfers.delete(res); }
  }
  return { routes, objects, recheck(active) {
    for (const [response, key] of transfers) if (active(key) === false) response.destroy();
  }, disconnect(id) {
    for (const [response, key] of transfers) if (key === id) response.destroy();
  } };
}
