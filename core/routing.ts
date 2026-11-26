import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import { versionMismatch } from './version.ts';

type Reply = (status: number, body: unknown) => void;

class RevokedKey extends Error {}

export interface Context {
  requireKey: () => void;
  req: IncomingMessage;
  res: ServerResponse;
  apiKey: string;
  append: (event: object) => void;
  reply: Reply;
  versionMismatch: typeof versionMismatch;
  withJson: (handle: (body: unknown) => void | Promise<void>) => Promise<void>;
}

export interface Route {
  method?: string;
  path: RegExp;
  handle: (context: Context, match: RegExpExecArray) => void | Promise<void>;
}

export function readRoutes(path: string, ids: () => Iterable<string>, get: (id: string) => object | undefined): Route[] {
  return [
    { method: 'GET', path: new RegExp('^' + path + '$'), handle: ({ reply }) => reply(200, Array.from(ids())) },
    { method: 'GET', path: new RegExp('^' + path + '/([^/?]+)$'), handle: ({ reply }, [, id]) => {
      const item = get(id);
      if (item === undefined) return reply(404, {});
      reply(200, item);
    } }
  ];
}

async function readJson(req: IncomingMessage, reply: Reply, handle: (body: unknown) => void | Promise<void>) {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of req) {
    const data: unknown = chunk;
    const bytes = Buffer.isBuffer(data) ? data : Buffer.from(String(data));
    length += bytes.length;
    if (length > 1024 * 1024) return reply(413, {});
    chunks.push(bytes);
  }
  let body: unknown;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString());
  } catch {
    return reply(400, { reasons: ['Invalid JSON'] });
  }
  await handle(body);
}

export function dispatch(routes: Route[], authenticate: (header?: string) => string | undefined,
  append: Context['append'], heard: (key: string) => void, diagnostic: (message: string) => void): RequestListener {
  return async (req, res) => {
    const reply: Reply = (status, body) => {
      if (status === 204) { res.writeHead(204).end(); return; }
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    };
    try {
      const apiKey = authenticate(req.headers.authorization);
      if (!apiKey) return reply(401, { error: 'Valid API key required' });
      const mismatch = versionMismatch('Program', req.headers['atlas-protocol-version']);
      if (mismatch) return reply(409, mismatch);
      const requireKey = () => {
        if (!authenticate(req.headers.authorization)) throw new RevokedKey();
      };
      heard(apiKey);
      for (const route of routes) {
        if (route.method && route.method !== req.method) continue;
        const match = route.path.exec(req.url ?? '');
        if (match) return await route.handle({ req, res, apiKey, requireKey, append, reply, versionMismatch,
          withJson: handle => readJson(req, reply, body => { requireKey(); return handle(body); }) }, match);
      }
      reply(404, {});
    } catch (error) {
      if (error instanceof RevokedKey) {
        if (res.headersSent) { res.destroy(); return; }
        return reply(401, { error: 'API key revoked' });
      }
      try { diagnostic('Request failed: ' + req.method + ' ' + req.url + ': ' + String(error)); }
      catch { /* Still answer the request when the diagnostic log is unavailable. */ }
      if (res.headersSent) { res.destroy(); return; }
      reply(500, { error: 'Could not process request' });
    }
  };
}
