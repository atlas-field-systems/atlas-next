import { STATUS_CODES } from 'node:http';
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import type { GatewayContact, GatewayId } from '../assets/contact.ts';
import { versionMismatch } from './version.ts';
import { IdCounterExhausted } from '../ids.ts';

type Reply = (status: number, body: unknown) => void;

class RevokedKey extends Error {}
class MissingGatewayId extends Error {}

export interface Context {
  requireKey: () => void;
  requireGateway: () => GatewayId;
  req: IncomingMessage;
  res: ServerResponse;
  apiKey: string;
  gatewayId: GatewayId | undefined;
  append: (event: object) => void;
  reply: Reply;
  diagnostic: (message: string) => void;
  withJson: (handle: (body: unknown) => void | Promise<void>) => Promise<void>;
}

export interface Route {
  gatewayWrite?: 'registration' | 'queued';
  method?: string;
  path: RegExp;
  checkHeaders?: (context: Pick<Context, 'req' | 'gatewayId'>) => { status: number; body: unknown } | undefined;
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
  append: Context['append'], contact: GatewayContact, diagnostic: Context['diagnostic']): RequestListener {
  type Result = { status: number; body: unknown };
  const latest = new Map<GatewayId, { scope: string; result: Result }>();
  const registrations = new Map<string, Result>();
  const inFlight = new Map<string, Promise<Result>>();
  function diagnose(message: string) {
    try { diagnostic(message); } catch { /* Let the request finish or the stream close even if logging fails. */ }
  }
  return async (req, res) => {
    const reply: Reply = (status, body) => {
      if (status === 204) { res.writeHead(204).end(); return; }
      if (status >= 300) {
        const details = typeof body === 'object' && body !== null ? body : {};
        const error = 'error' in details && typeof details.error === 'string' ? details.error : STATUS_CODES[status] ?? 'Request failed';
        body = 'reasons' in details ? { error, reasons: details.reasons } : { error };
      }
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
      const header = req.headers['atlas-gateway-id'];
      const gatewayId = contact.identify(header);
      if (header !== undefined && !gatewayId) return reply(404, { error: 'Unknown gateway' });
      if (gatewayId) contact.heard(gatewayId);
      const requireGateway = () => {
        if (!gatewayId) throw new MissingGatewayId();
        return gatewayId;
      };
      for (const route of routes) {
        if (route.method && route.method !== req.method) continue;
        const match = route.path.exec(req.url ?? '');
        if (!match) continue;
        const rejected = route.checkHeaders?.({ req, gatewayId });
        if (rejected) return reply(rejected.status, rejected.body);
        const handle = (reply: Reply) => route.handle({ req, res, apiKey, gatewayId, requireGateway, requireKey, append, reply, diagnostic: diagnose,
          withJson: handle => readJson(req, reply, body => { requireKey(); return handle(body); }) }, match);
        const key = req.headers['idempotency-key'];
        if (!gatewayId || !route.gatewayWrite || req.method !== 'POST') {
          return await handle(reply);
        }
        if (typeof key !== 'string' || !key) {
          return await handle((status, body) => {
            if (route.gatewayWrite === 'queued' && status < 400) latest.delete(gatewayId);
            reply(status, body);
          });
        }
        const scope = JSON.stringify([gatewayId, req.url, key]);
        const previous = latest.get(gatewayId);
        const receipt = route.gatewayWrite === 'registration' ? registrations.get(scope)
          : previous?.scope === scope ? previous.result : undefined;
        if (receipt) {
          req.resume();
          requireKey();
          return reply(receipt.status, receipt.body);
        }
        let pending = inFlight.get(scope);
        if (pending) {
          req.resume();
        } else {
          pending = (async () => {
            let result: Result | undefined;
            await handle((status, body) => {
              result = { status, body: structuredClone(body) };
              if (status >= 400) return;
              if (route.gatewayWrite === 'queued') latest.set(gatewayId, { scope, result });
              // Only creation allocates an Asset. Re-presentation already returns its known ID.
              else if (status === 201) registrations.set(scope, result);
            });
            if (!result) throw new Error('Missing gateway write response');
            return result;
          })().finally(() => inFlight.delete(scope));
          inFlight.set(scope, pending);
        }
        const result = await pending;
        requireKey();
        return reply(result.status, result.body);
      }
      reply(404, {});
    } catch (error) {
      if (error instanceof IdCounterExhausted) return reply(409, { error: error.message });
      if (error instanceof MissingGatewayId) return reply(403, { error: 'Atlas-Gateway-Id required' });
      if (error instanceof RevokedKey) {
        if (res.headersSent) { res.destroy(); return; }
        return reply(401, { error: 'API key revoked' });
      }
      diagnose('Request failed: ' + req.method + ' ' + req.url + ': ' + String(error));
      if (res.headersSent) { res.destroy(); return; }
      reply(500, { error: 'Could not process request' });
    }
  };
}
