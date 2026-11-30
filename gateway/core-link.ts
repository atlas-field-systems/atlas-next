import { isDeepStrictEqual } from 'node:util';
import { once } from 'node:events';
import { coreFetch, outbox, unavailable, UnknownGateway } from './outbox.ts';
import { taskSync, type AssetState } from './task-sync.ts';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import type { GatewayAssets } from './gateway-assets.ts';
import type { AssetFrameSink } from './asset-frames.ts';
import { protocolVersion, validate } from '@atlas/protocol';
import { isObject, object } from './json.ts';

interface Options {
  coreUrl: string;
  apiKey: string;
  path: string;
  assets: GatewayAssets;
  retryRegistration: boolean;
  event(message: string): void;
}

type CoreRun =
  | { kind: 'registering'; gatewayId?: string; ready: Promise<void> }
  | { kind: 'restoring'; gatewayId: string; ready: Promise<void> }
  | { kind: 'ready'; gatewayId: string }
  | { kind: 'failed'; gatewayId?: string; error: unknown };

function* savedEntries(value: unknown): Generator<[string, Record<string, unknown>]> {
  if (!Array.isArray(value)) throw new Error('Invalid gateway state');
  for (const pair of value) {
    if (!Array.isArray(pair) || typeof pair[0] !== 'string') throw new Error('Invalid identity');
    yield [pair[0], object(pair[1])];
  }
}

export async function startCoreLink({ coreUrl, apiKey, path, assets, retryRegistration, event }: Options) {
  let savedGatewayId: string | undefined;
  let run: CoreRun;
  const attempts = new Map<string, { key: string; description: unknown }>();
  if (existsSync(path)) {
    const stored = object(JSON.parse(readFileSync(path, 'utf8')));
    if (typeof stored.gatewayId !== 'string') throw new Error('Invalid gateway state');
    savedGatewayId = stored.gatewayId;
    for (const [identity, attempt] of savedEntries(stored.attempts === undefined ? [] : stored.attempts)) {
      if (typeof attempt.key !== 'string') throw new Error('Invalid registration key');
      attempts.set(identity, { key: attempt.key, description: attempt.description });
    }
    for (const [identity, item] of savedEntries(stored.assets)) {
      if (typeof item.assetId !== 'string') throw new Error('Invalid Asset ID');
      assets.register(identity, item.assetId, item.description);
    }
  }
  function save(gatewayId: string, bindings = assets.entries(), receipts = attempts.entries()) {
    writeFileSync(path + '.tmp', JSON.stringify({ gatewayId, assets: [...bindings], attempts: [...receipts] }));
    renameSync(path + '.tmp', path);
  }
  function finishRegistration(gatewayId: string, identity: string, assetId: string, description: unknown) {
    const bindings = new Map(assets.entries());
    const receipts = new Map(attempts);
    bindings.set(identity, { assetId, description });
    receipts.delete(identity);
    // Save the Asset binding and clear the pending attempt in one write before updating memory.
    save(gatewayId, bindings.entries(), receipts.entries());
    assets.register(identity, assetId, description);
    attempts.delete(identity);
  }
  function headers(run: string | undefined, key?: string): Record<string, string> {
    return { 'content-type': 'application/json', 'atlas-protocol-version': protocolVersion,
        'atlas-asset-protocol-version': protocolVersion,
        ...(key && { 'idempotency-key': key }),
        ...(apiKey && { authorization: 'Bearer ' + apiKey }),
        ...(run && { 'atlas-gateway-id': run }) };
  }
  async function post(route: string, body: unknown, run: string | undefined, key?: string) {
    return coreFetch(new URL(route, coreUrl), {
      method: 'POST',
      headers: headers(run, key),
      body: JSON.stringify(body)
    });
  }
  async function register(route: string, body: unknown, field: 'gatewayId' | 'assetId', run: string | undefined,
    key?: string): Promise<string> {
    const response = await post(route, body, run, key);
    if (!response.ok) throw new Error('Core registration failed: ' + response.status);
    const record = object(await response.json());
    const id: unknown = record[field];
    if (typeof id !== 'string') throw new Error('Invalid Core registration');
    return id;
  }
  const stateAvailable = new EventTarget();
  const cached = new Map<string, AssetState>();
  const receivers = new Map<string, (value: AssetState) => void>();
  const watches = new Map<string, AbortController>();
  function registeredRun() {
    return 'gatewayId' in run ? run.gatewayId : undefined;
  }
  async function readyRun() {
    while (run.kind !== 'ready') {
      if (run.kind === 'failed') throw run.error;
      await run.ready;
    }
    return run.gatewayId;
  }
  const enqueue = outbox(registeredRun, readyRun, recoverRun);
  let connected = false;
  async function createAsset(gatewayId: string, identity: string, description: unknown) {
    const attempt = attempts.get(identity) ?? { key: crypto.randomUUID(), description };
    if (!isDeepStrictEqual(attempt.description, description)) throw new Error('Asset description changed');
    // Persist the attempt before reserving the description or sending its key to Core.
    save(gatewayId, assets.entries(), new Map(attempts).set(identity, attempt).entries());
    attempts.set(identity, attempt);
    const assetId = await register('/registrations', { description }, 'assetId', gatewayId, attempt.key);
    if (registeredRun() !== gatewayId) throw new Error('Core run changed');
    finishRegistration(gatewayId, identity, assetId, description);
    return assetId;
  }
  async function rejection(response: Response, kind: string): Promise<string[]> {
    if (response.ok) return [];
    const result = object(await response.json());
    for (const value of [result.reasons, result.error]) {
      if (Array.isArray(value) && value.length && value.every(reason => typeof reason === 'string')) return value;
    }
    return [typeof result.error === 'string' ? result.error : 'Core rejected ' + kind + ': ' + response.status];
  }
  async function reportContact(assetId: string, inContact: boolean, run: string, key?: string) {
    const response = await post('/assets/' + assetId + '/reports/contact', { inContact }, run, key);
    if (!response.ok) throw new Error('Core contact report failed: ' + response.status);
  }
  async function restoreAssets(gatewayId: string, changed: boolean, starting: boolean) {
    if (changed) {
      for (const controller of watches.values()) controller.abort();
      watches.clear();
      cached.clear();
      attempts.clear();
      // Disconnected Assets supply a fresh description when they join the new run.
      assets.forgetDisconnected();
      for (const [identity, asset] of assets.entries()) {
        attempts.set(identity, { key: crypto.randomUUID(), description: asset.description });
      }
      save(gatewayId);
    }
    for (const identity of attempts.keys()) {
      const asset = assets.get(identity);
      if (asset) await createAsset(gatewayId, identity, asset.description);
    }
    save(gatewayId);
    if (starting) {
      // The new process has no Asset sockets. Core may still have the old process's last contact report.
      for (const [, { assetId }] of assets.entries()) {
        const response = await coreFetch(new URL('/assets/' + assetId, coreUrl), { headers: headers(gatewayId) });
        if (!response.ok) throw new Error('Core Asset read failed: ' + response.status);
        if (object(await response.json()).inContact !== false) await reportContact(assetId, false, gatewayId);
      }
    }
  }
  function beginRecovery(previous: string | undefined, starting: boolean) {
    // Publish the shared promise before the first request can complete.
    const ready: Promise<void> = Promise.resolve().then(async () => {
      while (true) {
        try {
          const gatewayId = await register('/gateways/registrations', {}, 'gatewayId', previous).catch(error => {
            if (!(error instanceof UnknownGateway)) throw error;
            previous = undefined;
            run = { kind: 'registering', ready };
            return register('/gateways/registrations', {}, 'gatewayId', undefined);
          });
          const changed = gatewayId !== previous;
          previous = gatewayId;
          run = { kind: 'restoring', gatewayId, ready };
          await restoreAssets(gatewayId, changed, starting);
          if (!starting) {
            for (const [identity, asset] of assets.entries()) {
              watch(identity, asset.assetId);
              void contact(identity, assets.inContact(identity))
                .catch(error => console.error('Could not restore Asset contact', identity, error));
            }
          }
          run = { kind: 'ready', gatewayId };
          return;
        } catch (error) {
          if (error instanceof UnknownGateway) {
            previous = undefined;
            run = { kind: 'registering', ready };
          } else if (!retryRegistration && !unavailable(error)) {
            run = { kind: 'failed', gatewayId: registeredRun(), error };
            throw error;
          }
          event('Core registration failed, retrying');
          await new Promise(resolve => setTimeout(resolve, 1000));
        }
      }
    });
    // Keep scoping writes to the current run until Core rejects its ID.
    run = { kind: 'registering', gatewayId: starting ? undefined : previous, ready };
    return ready;
  }
  await beginRecovery(savedGatewayId, true);
  const stream = taskSync(coreUrl, () => {
    const gatewayId = registeredRun();
    if (gatewayId) return headers(gatewayId);
  }, online => {
    if (connected === online) return;
    connected = online;
    event(online ? 'Core connected' : 'Core disconnected');
  }, recoverRun);
  async function recoverRun(rejectedId: string) {
    if (run.kind === 'registering' || run.kind === 'restoring') return run.ready;
    if (run.gatewayId === rejectedId) return beginRecovery(rejectedId, false);
    if (run.kind === 'failed') throw run.error;
  }
  function watch(identity: string, assetId: string) {
    const existing = watches.get(identity);
    if (existing) return existing.signal;
    const controller = new AbortController();
    watches.set(identity, controller);
    stream.subscribe(assetId, next => {
      cached.set(identity, next);
      stateAvailable.dispatchEvent(new Event(assetId));
      receivers.get(identity)?.(next);
      event(identity + ' state synchronized');
    }, controller.signal);
    return controller.signal;
  }
  for (const [identity, asset] of assets.entries()) watch(identity, asset.assetId);
  async function registerAsset(linkIdentity: string, description: unknown, version: unknown, signal: AbortSignal) {
    if (version !== protocolVersion) {
      return [`Asset Protocol version mismatch: expected ${protocolVersion}, received ${typeof version === 'string' ? version : '(missing)'}`];
    }
    const reasons = validate('assetDescription', description);
    if (reasons.length) return reasons;
    const gatewayId = await readyRun();
    if (registeredRun() !== gatewayId) throw new Error('Core run changed');
    const known = assets.get(linkIdentity);
    if (known && !isDeepStrictEqual(known.description, description)) throw new Error('Asset description changed');
    if (known && cached.has(linkIdentity)) return;
    let assetId: string;
    try {
      assetId = known ? await register('/registrations', { assetId: known.assetId }, 'assetId', gatewayId)
        : await createAsset(gatewayId, linkIdentity, description);
    } catch (error) {
      if (!(error instanceof UnknownGateway)) throw error;
      await recoverRun(gatewayId);
      throw new Error('Core run changed');
    }
    if (registeredRun() !== gatewayId) throw new Error('Core run changed');
    const watchSignal = watch(linkIdentity, assetId);
    if (!cached.has(linkIdentity)) {
      await once(stateAvailable, assetId, { signal: AbortSignal.any([signal, watchSignal]) });
    }
  }
  function boundAssetId(identity: string) {
    const asset = assets.get(identity);
    if (!asset) throw new Error('Unknown Asset');
    return asset.assetId;
  }
  function contact(identity: string, inContact: boolean) {
    return enqueue((run, key) => reportContact(boundAssetId(identity), inContact, run, key));
  }
  function subscribe(identity: string, deliver: (state: AssetState) => void, signal: AbortSignal) {
    receivers.set(identity, deliver);
    const current = cached.get(identity);
    if (current) deliver(current);
    signal.addEventListener('abort', () => {
      if (receivers.get(identity) === deliver) receivers.delete(identity);
    }, { once: true });
  }
  const sink = (identity: string): AssetFrameSink => ({
    async report(frameKind, record) {
      if (!isObject(record) || 'assetId' in record) return ['Invalid Asset record'];
      let route: string;
      let body: unknown = record;
      let taskPath: string | undefined;
      if (frameKind === 'queue') {
        const asset = assets.get(identity);
        if (!asset) return ['Unknown Asset'];
        const reasons = validate('taskQueue', { ...record, assetId: asset.assetId });
        if (reasons.length) return reasons;
        route = '/queue/reports';
      } else if (frameKind === 'taskState') {
        const reasons = validate('taskStateReport', record);
        if (reasons.length) return reasons;
        const { taskId, ...report } = record;
        if (typeof taskId !== 'string') return ['Invalid Task ID'];
        taskPath = '/tasks/' + encodeURIComponent(taskId);
        route = taskPath + '/reports';
        body = report;
      } else if (frameKind === 'report') {
        const { kind, payload } = record;
        if (kind !== 'position' && kind !== 'battery' && kind !== 'setting' && kind !== 'camera') return ['Unsupported report kind'];
        const reasons = validate(kind, payload);
        if (reasons.length) return reasons;
        route = '/reports/' + kind;
        body = payload;
      } else return ['Unknown frame kind'];
      return enqueue(async (run, key) => {
        // Recovery can replace the binding while the write waits in the outbox.
        const asset = assets.get(identity);
        if (!asset) return ['Unknown Asset'];
        if (taskPath) {
          const lookup = await coreFetch(new URL(taskPath, coreUrl), { headers: headers(run) });
          if (!lookup.ok || object(object(await lookup.json()).task).assetId !== asset.assetId) {
            return ['Unknown Task for this Asset'];
          }
        }
        return rejection(await post(taskPath ? route : '/assets/' + asset.assetId + route, body, run, key), 'report');
      });
    },
    async upload(name, bytes) {
      return enqueue(async (run, key) => {
        const response = await coreFetch(new URL('/objects?' + new URLSearchParams({ name }), coreUrl), {
          method: 'POST',
          headers: { ...headers(run, key), 'content-type': 'application/octet-stream' }, body: bytes
        });
        if (!response.ok) throw new Error('Core upload failed: ' + response.status);
        const { objectId } = object(await response.json());
        if (typeof objectId !== 'string') throw new Error('Invalid Core Object ID');
        return objectId;
      });
    },
    async observe(record) {
      const reasons = validate('observation', record);
      if (reasons.length) return reasons;
      return enqueue(async (run, key) => rejection(
        await post('/assets/' + boundAssetId(identity) + '/reports/observation', record, run, key), 'observation'));
    }
  });
  return { registerAsset, contact, subscribe, sink, close: stream.close,
    get connected() { return connected; },
    get gatewayId() { return registeredRun(); },
    stateFor(identity: string) { return cached.get(identity); }
  };
}
