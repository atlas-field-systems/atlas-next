import { geoFeatures } from './geo-features.ts';
import { handleObject } from './objects.ts';
import { versionMismatch } from './version.ts';
import { randomUUID } from 'node:crypto';
import { createEventLog } from './live-events.ts';
import { createServer, type ServerOptions } from 'node:https';
import { once } from 'node:events';
import { join } from 'node:path';
import { validate } from '@atlas/protocol';

import { AssetPicture } from './reports.ts';
import { Tasks } from './tasks.ts';
import { Accounts } from './accounts.ts';

interface Config {
  dataDir: string;
  apiKeys: readonly string[];
  tls: Pick<ServerOptions, 'cert' | 'key'>;
  port: number;
  host: string;
}

export async function startCore(config: Config) {
  const picture = new AssetPicture();
  const accounts = new Accounts(config.dataDir);
  const log = createEventLog(join(config.dataDir, 'events.jsonl'));
  const append = (event: object) => log.append(event);
  const tasks = new Tasks(append);
  const handleGeoFeature = geoFeatures(append);
  const isAuthorized = (header?: string) => config.apiKeys.some(key =>
    key.length > 0 && header === 'Bearer ' + key);
  const server = createServer(config.tls, async (req, res) => {
    const reply = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    };
    const authorized = config.apiKeys.find(key =>
      key.length > 0 && req.headers.authorization === 'Bearer ' + key);
    if (!authorized) return reply(401, { error: 'Valid API key required' });
    const programMismatch = versionMismatch('Program', req.headers['atlas-protocol-version']);
    if (programMismatch) return reply(409, programMismatch);
    if (/^\/geo-features(?:[/?]|$)/.test(req.url ?? "")) {
      try { await handleGeoFeature(req, reply); }
      catch { reply(500, { error: "Could not record geo feature" }); }
      return;
    }
    if (/^\/objects(?:[/?]|$)/.test(req.url ?? '')) {
      try { await handleObject(req, res, config.dataDir, authorized, append); }
      catch { if (!res.headersSent) reply(500, { error: 'Object storage failed' }); }
      return;
    }
    if (req.method === 'GET' && req.url === '/picture') return reply(200, picture.snapshot());
    const url = req.url ?? '';
    const listedAsset = /^\/assets\/([^/]+)\/tasks$/.exec(url)?.[1];
    if (req.method === 'GET' && listedAsset) return tasks.list(listedAsset, reply);
    const taskId = /^\/tasks\/([^/]+)\/reports$/.exec(url)?.[1];
    const report = /^\/assets\/([^/]+)\/reports\/([^/]+)$/.exec(req.url ?? '');
    const accountRoutes = ['/login', '/accounts/create', '/accounts/remove', '/accounts/role', '/accounts/password'];
    if (req.method !== 'POST' || (!report && !taskId && url !== '/tasks' && req.url !== '/registrations' && !accountRoutes.includes(req.url ?? ''))) return reply(404, {});
    if (req.url === '/registrations') {
      const assetMismatch = versionMismatch('Asset', req.headers['atlas-asset-protocol-version']);
      if (assetMismatch) return reply(409, assetMismatch);
    }
    try {
      const chunks: Buffer[] = [];
      let length = 0;
      for await (const chunk of req) {
        const bytes = Buffer.from(chunk);
        length += bytes.length;
        if (length > 1024 * 1024) return reply(413, {});
        chunks.push(bytes);
      }
      let registration: unknown;
      try {
        registration = JSON.parse(Buffer.concat(chunks).toString());
      } catch {
        return reply(400, { reasons: ['Invalid JSON'] });
      }
      if (url === '/tasks') return tasks.create(registration, reply);
      if (taskId) return tasks.report(taskId, authorized, registration, reply);
      if (report) {
        const result = picture.report(report[1], authorized, report[2], registration, append);
        return reply(result.status, result.body);
      }
      if (req.url && req.url !== '/registrations') {
        const session = req.headers['x-atlas-session'];
        return await accounts.handle(req.url, registration, typeof session === 'string' ? session : undefined, reply);
      }
      const reasons = validate('registration', registration);
      if (reasons.length || typeof registration !== 'object' || registration === null) return reply(400, { reasons });
      const assetId = randomUUID();
      const event = { type: 'registration', assetId, ...registration };
      append(event);
      // The Protocol validator checked the full description before the event was accepted.
      const { description } = registration as { description: Parameters<AssetPicture['register']>[1] };
      picture.register(assetId, description, authorized);
      tasks.assets.set(assetId, { commands: description.commands, gateway: authorized });
      reply(201, { assetId });
    } catch {
      reply(500, { error: 'Could not process request' });
    }
  });
  server.once('close', () => accounts.close());
  log.attach(server, isAuthorized);
  server.listen(config.port, config.host);
  await once(server, 'listening');
  return server;
}
