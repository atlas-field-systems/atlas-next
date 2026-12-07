import type { AssetEntry } from '../assets/assets.ts';
import type { GatewayId } from '../assets/contact.ts';
import type { Task } from '../tasks/task-lifecycle.ts';
import type { Context } from './routing.ts';

type GatewayContext = Context & { gatewayId: GatewayId };
type Handled = void | Promise<void>;
type Reply = Context['reply'];

type RegistrationTarget = { kind: 'new' } | { kind: 'existing'; assetId: string } | { kind: 'invalid'; reasons: string[] };

export type GatewayCall =
  | { kind: 'registration'; target: (body: unknown) => RegistrationTarget;
      handle: (context: GatewayContext, body: unknown, existing?: AssetEntry) => Handled }
  | { kind: 'queued'; target: 'asset'; handle: (context: Context, asset: AssetEntry, body: unknown, match: RegExpExecArray) => Handled }
  | { kind: 'queued'; target: 'task'; handle: (context: Context, asset: AssetEntry, task: Task, body: unknown) => Handled }
  | { kind: 'read'; target: 'asset'; handle: (context: Context, asset: AssetEntry) => Handled }
  | { kind: 'upload'; handle: (context: Context) => Handled };

interface ReplayRequest {
  kind: 'registration' | 'queued';
  gatewayId: GatewayId;
  url: string | undefined;
  key: string | string[] | undefined;
  discardBody: () => void;
  requireKey: () => void;
}

export function createGatewayWriteReplay() {
  type Result = { status: number; body: unknown };
  const latest = new Map<GatewayId, { scope: string; result: Result }>();
  const registrations = new Map<string, Result>();
  const inFlight = new Map<string, Promise<Result>>();

  return async function replay({ kind, gatewayId, url, key, discardBody, requireKey }: ReplayRequest,
    handle: (reply: Reply) => Handled, reply: Reply): Promise<void> {
    if (typeof key !== 'string' || !key) {
      return await handle((status, body) => {
        if (kind === 'queued' && status < 400) latest.delete(gatewayId);
        reply(status, body);
      });
    }
    const scope = JSON.stringify([gatewayId, url, key]);
    const previous = latest.get(gatewayId);
    const receipt = kind === 'registration' ? registrations.get(scope)
      : previous?.scope === scope ? previous.result : undefined;
    if (receipt) {
      discardBody();
      requireKey();
      return reply(receipt.status, receipt.body);
    }
    let pending = inFlight.get(scope);
    if (pending) {
      discardBody();
    } else {
      pending = (async () => {
        let result: Result | undefined;
        await handle((status, body) => {
          result = { status, body: structuredClone(body) };
          if (status >= 400) return;
          if (kind === 'queued') latest.set(gatewayId, { scope, result });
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
  };
}

export function createGatewayWrites({ findAsset, findTask }: {
  findAsset: (assetId: string) => AssetEntry | undefined;
  findTask: (taskId: string) => Task | undefined;
}) {
  const replay = createGatewayWriteReplay();

  function ownedAsset(assetId: string, { gatewayId, reply }: GatewayContext) {
    const entry = findAsset(assetId);
    if (!entry) return void reply(404, { error: 'Unknown Asset' });
    if (entry.gatewayId !== gatewayId) return void reply(403, { error: 'Asset belongs to another gateway' });
    return entry;
  }

  function handle(call: GatewayCall, context: Context, match: RegExpExecArray): Handled {
    if (call.kind === 'upload') return call.handle(context);
    const { gatewayId, reply, withJson } = context;
    if (!gatewayId) return reply(403, { error: 'Atlas-Gateway-Id required' });
    const gateway = { ...context, gatewayId };
    if (call.kind === 'registration') return withJson(body => {
      const target = call.target(body);
      if (target.kind === 'new') return call.handle(gateway, body);
      if (target.kind === 'invalid') return reply(400, { reasons: target.reasons });
      const asset = ownedAsset(target.assetId, gateway);
      if (asset) return call.handle(gateway, body, asset);
    });

    const [, id] = match; // Gateway routes on an Asset or Task capture its ID first.
    if (call.kind === 'read') {
      const asset = ownedAsset(id, gateway);
      if (asset) return call.handle(gateway, asset);
      return;
    }
    return withJson(body => {
      if (call.target === 'task') {
        const task = findTask(id);
        if (!task) return reply(404, { error: 'Unknown Task' });
        const asset = ownedAsset(task.assetId, gateway);
        if (asset) return call.handle(gateway, asset, task, body);
      } else {
        const asset = ownedAsset(id, gateway);
        if (asset) return call.handle(gateway, asset, body, match);
      }
    });
  }

  return function gatewayWrites(call: GatewayCall, match: RegExpExecArray, contextFor: (reply: Reply) => Context, reply: Reply) {
    const context = contextFor(reply);
    const { gatewayId, req, requireKey } = context;
    if (!gatewayId || call.kind === 'read' || req.method !== 'POST') return handle(call, context, match);
    return replay({
      kind: call.kind === 'registration' ? 'registration' : 'queued', gatewayId,
      url: req.url, key: req.headers['idempotency-key'], discardBody: () => req.resume(), requireKey
    }, reply => handle(call, contextFor(reply), match), reply);
  };
}

export type GatewayWrites = ReturnType<typeof createGatewayWrites>;
