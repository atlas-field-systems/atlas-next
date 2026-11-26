import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import { versionMismatch } from './version.ts';

type Reply = (status: number, body: unknown) => void;

interface Context {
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

async function readJson(req: IncomingMessage, reply: Reply, handle: (body: unknown) => void | Promise<void>) {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of req) {
    const bytes = Buffer.from(chunk);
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
  append: Context['append'], heard: (key: string) => void): RequestListener {
  return async (req, res) => {
    const reply: Reply = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    };
    const apiKey = authenticate(req.headers.authorization);
    if (!apiKey) return reply(401, { error: 'Valid API key required' });
    const mismatch = versionMismatch('Program', req.headers['atlas-protocol-version']);
    if (mismatch) return reply(409, mismatch);
    try {
      heard(apiKey);
      for (const route of routes) {
        if (route.method && route.method !== req.method) continue;
        const match = route.path.exec(req.url ?? '');
        if (match) return await route.handle({ req, res, apiKey, append, reply, versionMismatch,
          withJson: handle => readJson(req, reply, handle) }, match);
      }
      reply(404, {});
    } catch {
      reply(500, { error: 'Could not process request' });
    }
  };
}
