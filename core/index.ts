import { versionMismatch } from './version.ts';
import { randomUUID } from 'node:crypto';
import { createEventLog } from './live-events.ts';
import { createServer, type ServerOptions } from 'node:https';
import { once } from 'node:events';
import { join } from 'node:path';
import { validate } from '@atlas/protocol';

interface Config {
  dataDir: string;
  apiKeys: readonly string[];
  tls: Pick<ServerOptions, 'cert' | 'key'>;
  port: number;
  host: string;
}

export async function startCore(config: Config) {
  const log = createEventLog(join(config.dataDir, 'events.jsonl'));
  const authorized = (header?: string) => config.apiKeys.some(key =>
    key.length > 0 && header === 'Bearer ' + key);
  const server = createServer(config.tls, async (req, res) => {
    const reply = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    };
    if (!authorized(req.headers.authorization)) return reply(401, { error: 'Valid API key required' });
    const programMismatch = versionMismatch('Program', req.headers['atlas-protocol-version']);
    if (programMismatch) return reply(409, programMismatch);
    if (req.method !== 'POST' || req.url !== '/registrations') return reply(404, {});
    const assetMismatch = versionMismatch('Asset', req.headers['atlas-asset-protocol-version']);
    if (assetMismatch) return reply(409, assetMismatch);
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
      const reasons = validate('registration', registration);
      if (reasons.length || typeof registration !== 'object' || registration === null) return reply(400, { reasons });
      const assetId = randomUUID();
      const event = { type: 'registration', assetId, ...registration };
      log.append(event);
      reply(201, { assetId });
    } catch {
      reply(500, { error: 'Could not record registration' });
    }
  });
  log.attach(server, authorized);
  server.listen(config.port, config.host);
  await once(server, 'listening');
  return server;
}
