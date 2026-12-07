import { isDeepStrictEqual } from 'node:util';
import { once } from 'node:events';
import { coreFetch, outbox, unavailable, UnknownGateway } from './outbox.ts';
import { taskSync, type AssetState } from './task-sync.ts';
import { openBindingStore, type AssetBinding } from './binding-store.ts';
import type { AssetFrameSink, AssetRegistrationResult, AssetUpdate } from './asset-frames.ts';
import { commandAvailabilityErrors, isAssetId, isAssetRegistration, isObjectId, protocolVersion, validate, validateAssetReport, validationErrors,
  type AssetRegistration, type CommandAvailability } from '@atlas/protocol';
import { isRecord } from '../shared/record.ts';
import { object } from './json.ts';

export interface AssetView {
  id: string;
  type: string;
  contact: boolean;
  tasks?: AssetState['tasks'];
}

interface Options {
  coreUrl: string;
  apiKey: string;
  path: string;
  retryRegistration: boolean;
  event(message: string): void;
  diagnostic?(message: string): void;
  onAssets?(read: () => AssetView[]): void;
}

type CoreRun =
  | { kind: 'registering'; gatewayId?: string; ready: Promise<void> }
  | { kind: 'restoring'; gatewayId: string; ready: Promise<void> }
  | { kind: 'ready'; gatewayId: string }
  | { kind: 'failed'; gatewayId?: string; error: unknown };

export async function startCoreLink({ coreUrl, apiKey, path, retryRegistration, event,
  diagnostic = console.error, onAssets }: Options) {
  const assets = openBindingStore(path);
  let run: CoreRun;
  function finishRegistration(gatewayId: string, identity: string, binding: AssetBinding) {
    if (registeredRun() !== gatewayId) throw new Error('Core run changed');
    const previous = assets.get(identity);
    assets.finishRegistration(identity, binding);
    if (previous?.assetId !== binding.assetId) {
      receivers.get(identity)?.({ kind: 'welcome', record: { assetId: binding.assetId } });
    }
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
    if (typeof id !== 'string' || (field === 'assetId' && !isAssetId(id))) throw new Error('Invalid Core registration');
    return id;
  }
  const stateAvailable = new EventTarget();
  const cached = new Map<string, AssetState>();
  onAssets?.(() => Array.from(assets.entries(), ([id, { description }]) => ({
    id, type: description.type, contact: assets.inContact(id), tasks: cached.get(id)?.tasks
  })));
  const receivers = new Map<string, (update: AssetUpdate) => void>();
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
  async function createAsset(gatewayId: string, identity: string, registration: AssetRegistration) {
    const { key, ...original } = assets.beginRegistration(identity, registration);
    const assetId = await register('/registrations', original, 'assetId', gatewayId, key);
    return { assetId, ...original };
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
  async function writeAvailability(assetId: string, payload: CommandAvailability, run: string, key: string) {
    return rejection(await post('/assets/' + assetId + '/reports/commandAvailability', payload, run, key), 'report');
  }
  function reportAvailability(identity: string, payload: CommandAvailability) {
    assets.updateAvailability(identity, payload);
    return enqueue((run, key) => writeAvailability(boundAssetId(identity), payload, run, key));
  }
  async function restoreAssets(gatewayId: string, starting: boolean) {
    for (const identity of assets.pendingIdentities()) {
      const asset = assets.get(identity);
      if (!asset) continue;
      const binding = await createAsset(gatewayId, identity, asset);
      if (!isDeepStrictEqual(binding.availableCommands, asset.availableCommands)) {
        // The outbox waits for recovery, so only recovery can write here.
        const reasons = await writeAvailability(binding.assetId, { availableCommands: asset.availableCommands },
          gatewayId, crypto.randomUUID());
        if (reasons.length) throw new Error(reasons.join(', '));
      }
      finishRegistration(gatewayId, identity, {
        ...binding, availableCommands: assets.get(identity)?.availableCommands ?? asset.availableCommands
      });
    }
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
          previous = gatewayId;
          if (gatewayId !== assets.gatewayId) {
            assets.startRun(gatewayId);
            for (const controller of watches.values()) controller.abort();
            watches.clear();
            cached.clear();
          }
          run = { kind: 'restoring', gatewayId, ready };
          await restoreAssets(gatewayId, starting);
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
  await beginRecovery(assets.gatewayId, true);
  const stream = taskSync(coreUrl, () => {
    const gatewayId = registeredRun();
    if (gatewayId) return headers(gatewayId);
  }, online => {
    if (connected === online) return;
    connected = online;
    event(online ? 'Core connected' : 'Core disconnected');
  }, recoverRun, diagnostic);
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
      receivers.get(identity)?.({ kind: 'state', record: next });
      event(identity + ' state synchronized');
    }, controller.signal);
    return controller.signal;
  }
  for (const [identity, asset] of assets.entries()) watch(identity, asset.assetId);
  async function registerAsset(linkIdentity: string, registration: unknown, version: unknown, signal: AbortSignal): Promise<AssetRegistrationResult> {
    if (version !== protocolVersion) {
      return { reasons: [`Asset Protocol version mismatch: expected ${protocolVersion}, received ${typeof version === 'string' ? version : '(missing)'}`] };
    }
    if (!isAssetRegistration(registration)) return { reasons: validationErrors(isAssetRegistration) };
    const { description, availableCommands } = registration;
    const reasons = commandAvailabilityErrors(description, registration);
    if (reasons.length) return { reasons };
    const gatewayId = await readyRun();
    if (registeredRun() !== gatewayId) throw new Error('Core run changed');
    const known = assets.get(linkIdentity);
    if (known && !isDeepStrictEqual(known.description, description)) throw new Error('Asset description changed');
    if (known && cached.has(linkIdentity)) {
      // A returning Asset can use its last Task state while Core is offline.
      void reportAvailability(linkIdentity, { availableCommands })
        .then(reasons => { if (reasons.length) throw new Error(reasons.join(', ')); })
        .catch(error => console.error('Could not report Asset Command availability', linkIdentity, error));
      return { assetId: known.assetId };
    }
    let asset: AssetBinding;
    try {
      if (known) {
        await register('/registrations', { assetId: known.assetId }, 'assetId', gatewayId);
        const current = assets.get(linkIdentity);
        if (registeredRun() !== gatewayId || !current) throw new Error('Core run changed');
        asset = current;
      } else {
        asset = await createAsset(gatewayId, linkIdentity, registration);
        finishRegistration(gatewayId, linkIdentity, asset);
      }
      if (known || !isDeepStrictEqual(asset.availableCommands, availableCommands)) {
        const reasons = await reportAvailability(linkIdentity, { availableCommands });
        if (reasons.length) return { reasons };
      }
    } catch (error) {
      if (!(error instanceof UnknownGateway)) throw error;
      await recoverRun(gatewayId);
      throw new Error('Core run changed');
    }
    if (registeredRun() !== gatewayId) throw new Error('Core run changed');
    const watchSignal = watch(linkIdentity, asset.assetId);
    if (!cached.has(linkIdentity)) {
      await once(stateAvailable, asset.assetId, { signal: AbortSignal.any([signal, watchSignal]) });
    }
    return { assetId: asset.assetId };
  }
  function boundAssetId(identity: string) {
    const asset = assets.get(identity);
    if (!asset) throw new Error('Unknown Asset');
    return asset.assetId;
  }
  function contact(identity: string, inContact: boolean) {
    assets.setContact(identity, inContact);
    return enqueue((run, key) => reportContact(boundAssetId(identity), inContact, run, key));
  }
  function subscribe(identity: string, deliver: (update: AssetUpdate) => void, signal: AbortSignal) {
    receivers.set(identity, deliver);
    const current = cached.get(identity);
    if (current) deliver({ kind: 'state', record: current });
    signal.addEventListener('abort', () => {
      if (receivers.get(identity) === deliver) receivers.delete(identity);
    }, { once: true });
  }
  async function reportAsset(identity: string, kind: string, payload: unknown): Promise<string[]> {
    const asset = assets.get(identity);
    if (!asset) return ['Unknown Asset'];
    // Contact reports come from the Fieldlink's contact tracking.
    const report = kind === 'contact' ? { error: 'Unsupported report kind' } : validateAssetReport(asset.description, kind, payload);
    if (!('kind' in report)) {
      const reasons = 'error' in report ? [report.error] : report.reasons;
      diagnostic(`Asset ${asset.assetId} report ${JSON.stringify(kind)} refused: ${reasons.join(', ')}`);
      return reasons;
    }
    if (report.kind === 'commandAvailability') return reportAvailability(identity, report.payload);
    return enqueue(async (run, key) => rejection(
      await post('/assets/' + boundAssetId(identity) + '/reports/' + report.kind, report.payload, run, key),
      report.kind === 'observation' ? 'observation' : 'report'));
  }
  const sink = (identity: string): AssetFrameSink => ({
    async report(frameKind, record) {
      if (!isRecord(record) || 'assetId' in record) return ['Invalid Asset record'];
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
        // Observations use their own Fieldlink frame (D122).
        if (typeof kind !== 'string' || kind === 'observation') return ['Unsupported report kind'];
        return reportAsset(identity, kind, payload);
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
        if (!isObjectId(objectId)) throw new Error('Invalid Core Object ID');
        return objectId;
      });
    },
    observe(record) {
      return reportAsset(identity, 'observation', record);
    }
  });
  return { registerAsset, contact, subscribe, sink, close: stream.close,
    get connected() { return connected; },
    get gatewayId() { return registeredRun(); },
    stateFor(identity: string) { return cached.get(identity); }
  };
}
