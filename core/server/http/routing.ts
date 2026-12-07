import { STATUS_CODES } from 'node:http';
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import { AdmissionError, type Admission, type AdmittedCaller } from './admission.ts';
import type { GatewayCall, GatewayWrites } from './gateway-writes.ts';
import { IdCounterExhausted } from '../ids.ts';

type Reply = (status: number, body: unknown) => void;

export interface Context extends Pick<AdmittedCaller, 'apiKeyId' | 'gatewayId' | 'recheck' | 'requireKey'> {
  req: IncomingMessage;
  res: ServerResponse;
  append: (event: object) => void;
  reply: Reply;
  diagnostic: (message: string) => void;
  withJson: (handle: (body: unknown) => void | Promise<void>) => Promise<void>;
}

interface RouteMatch {
  method?: string;
  path: RegExp;
  checkHeaders?: (context: Pick<Context, 'req' | 'gatewayId'>) => { status: number; body: unknown } | undefined;
}

export type Route = RouteMatch & (
  | { gateway?: undefined; handle: (context: Context, match: RegExpExecArray) => void | Promise<void> }
  | { gateway: GatewayCall }
);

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

export function dispatch(routes: Route[], admission: Admission, gatewayWrites: GatewayWrites,
  append: Context['append'], diagnostic: Context['diagnostic']): RequestListener {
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
      const result = admission.admit(req.headers);
      if (result.kind === 'rejected') return reply(result.rejection.status, result.rejection.body);
      const { caller } = result;
      const { gatewayId, requireKey } = caller;
      const contextFor = (reply: Reply): Context => ({ ...caller, req, res, append, reply, diagnostic: diagnose,
        withJson: handle => readJson(req, reply, body => { requireKey(); return handle(body); }) });
      for (const route of routes) {
        if (route.method && route.method !== req.method) continue;
        const match = route.path.exec(req.url ?? '');
        if (!match) continue;
        const rejected = route.checkHeaders?.({ req, gatewayId });
        if (rejected) return reply(rejected.status, rejected.body);
        return await (route.gateway ? gatewayWrites(route.gateway, match, contextFor, reply) : route.handle(contextFor(reply), match));
      }
      reply(404, {});
    } catch (error) {
      if (error instanceof IdCounterExhausted) return reply(409, { error: error.message });
      if (error instanceof AdmissionError) {
        if (res.headersSent) { res.destroy(); return; }
        return reply(error.rejection.status, error.rejection.body);
      }
      diagnose('Request failed: ' + req.method + ' ' + req.url + ': ' + String(error));
      if (res.headersSent) { res.destroy(); return; }
      reply(500, { error: 'Could not process request' });
    }
  };
}
