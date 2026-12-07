import { isDeepStrictEqual } from 'node:util';
import { once } from 'node:events';
import { coreFetch, outbox, unavailable, UnknownGateway } from './outbox.ts';
import { taskSync, type AssetState } from './task-sync.ts';
import { existsSync, readFileSync } from 'node:fs';
import type { AssetBinding, GatewayAssets } from './gateway-assets.ts';
import type { AssetFrameSink, AssetRegistrationResult, AssetUpdate } from './asset-frames.ts';
import { commandAvailabilityErrors, isAssetId, isAssetRegistration, isObjectId, protocolVersion, validate, validateAssetReport, fieldlinkReportKinds, validationErrors,
  type AssetRegistration, type CommandAvailability } from '@atlas/protocol';
import { isRecord } from '../shared/record.ts';
import { object } from './json.ts';
import { writeFileAtomic } from '../shared/atomic-file.ts';

interface Options {
  coreUrl: string;
  apiKey: string;
  path: string;
  assets: GatewayAssets;
  retryRegistration: boolean;
  event(message: string): void;
  diagnostic?(message: string): void;
}

type CoreRun =
  | { kind: 'registering'; gatewayId?: string; ready: Promise<void> }
  | { kind: 'restoring'; gatewayId: string; ready: Promise<void> }
  | { kind: 'ready'; gatewayId: string }
  | { kind: 'failed'; gatewayId?: string; error: unknown };

type RegistrationAttempt = AssetRegistration & { key: string };

function* savedEntries(value: unknown): Generator<[string, Record<string, unknown>]> {
  if (!Array.isArray(value)) throw new Error('Invalid gateway state');
  for (const pair of value) {
    if (!Array.isArray(pair) || typeof pair[0] !== 'string') throw new Error('Invalid identity');
    yield [pair[0], object(pair[1])];
  }
}

function savedRegistration({ description, availableCommands }: Record<string, unknown>): AssetRegistration {
  const registration = { description, availableCommands };
  if (!isAssetRegistration(registration) || commandAvailabilityErrors(registration.description, registration).length) {
    throw new Error('Invalid saved Asset registration');
  }
  return registration;
}

export async function startCoreLink({ coreUrl, apiKey, path, assets, retryRegistration, event, diagnostic = console.error }: Options) {
  let savedGatewayId: string | undefined;
  let run: CoreRun;
  const attempts = new Map<string, RegistrationAttempt>();
  if (existsSync(path)) {
    const stored = object(JSON.parse(readFileSync(path, 'utf8')));
    if (typeof stored.gatewayId !== 'string') throw new Error('Invalid gateway state');
    savedGatewayId = stored.gatewayId;
    for (const [identity, attempt] of savedEntries(stored.attempts === undefined ? [] : stored.attempts)) {
      if (typeof attempt.key !== 'string') throw new Error('Invalid registration key');
      attempts.set(identity, { key: attempt.key, ...savedRegistration(attempt) });
    }
    for (const [identity, item] of savedEntries(stored.assets)) {
      if (!isAssetId(item.assetId)) throw new Error('Invalid Asset ID');
      assets.set(identity, { assetId: item.assetId, ...savedRegistration(item) });
    }
  }
  function save(gatewayId: string, bindings = assets.entries(), receipts = attempts.entries()) {
    writeFileAtomic(path, JSON.stringify({ gatewayId, assets: [...bindings], attempts: [...receipts] }));
    savedGatewayId = gatewayId;
  }
  function finishRegistration(gatewayId: string, identity: string, binding: AssetBinding) {
    if (registeredRun() !== gatewayId) throw new Error('Core run changed');
    const bindings = new Map(assets.entries());
    const receipts = new Map(attempts);
    bindings.set(identity, binding);
    receipts.delete(identity);
    // Save the Asset binding and clear the pending attempt in one write before updating memory.
    save(gatewayId, bindings.entries(), receipts.entries());
    const previous = assets.get(identity);
    assets.set(identity, binding);
    attempts.delete(identity);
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
  async function createAsset(gatewayId: string, identity: string, { description, availableCommands }: AssetRegistration) {
    const attempt = attempts.get(identity) ?? { key: crypto.randomUUID(), description, availableCommands };
    if (!isDeepStrictEqual(attempt.description, description)) throw new Error('Asset description changed');
    // Persist the attempt before reserving the description or sending its key to Core.
    save(gatewayId, assets.entries(), new Map(attempts).set(identity, attempt).entries());
    attempts.set(identity, attempt);
    const { key, ...original } = attempt;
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
  function reportAvailability(identity: string, asset: AssetBinding, payload: CommandAvailability) {
    if (!isDeepStrictEqual(asset.availableCommands, payload.availableCommands)) {
      const gatewayId = registeredRun() ?? savedGatewayId;
      if (!gatewayId) throw new Error('Unknown gateway');
      const binding = { ...asset, ...payload };
      save(gatewayId, new Map(assets.entries()).set(identity, binding).entries());
      assets.set(identity, binding);
    }
    return enqueue((run, key) => writeAvailability(boundAssetId(identity), payload, run, key));
  }
  async function restoreAssets(gatewayId: string, changed: boolean, starting: boolean) {
    if (changed) {
      for (const controller of watches.values()) controller.abort();
      watches.clear();
      cached.clear();
      attempts.clear();
      // Disconnected Assets supply a fresh description when they join the new run.
      assets.forgetDisconnected();
      for (const [identity, { description, availableCommands }] of assets.entries()) {
        attempts.set(identity, { key: crypto.randomUUID(), description, availableCommands });
      }
      save(gatewayId);
    }
    for (const identity of attempts.keys()) {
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
      void reportAvailability(linkIdentity, known, { availableCommands })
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
        const reasons = await reportAvailability(linkIdentity, asset, { availableCommands });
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
  async function reportAsset(identity: string, frame: 'report' | 'observation', kind: string, payload: unknown): Promise<string[]> {
    const asset = assets.get(identity);
    if (!asset) return ['Unknown Asset'];
    const inFrame = frame === 'observation' ? kind === 'observation' : fieldlinkReportKinds.includes(kind);
    const report = inFrame ? validateAssetReport(asset.description, kind, payload) : { error: 'Unsupported report kind' };
    if (!('kind' in report)) {
      const reasons = 'error' in report ? [report.error] : report.reasons;
      diagnostic(`Asset ${asset.assetId} report ${JSON.stringify(kind)} refused: ${reasons.join(', ')}`);
      return reasons;
    }
    if (report.kind === 'commandAvailability') return reportAvailability(identity, asset, report.payload);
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
        if (typeof kind !== 'string') return ['Unsupported report kind'];
        return reportAsset(identity, 'report', kind, payload);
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
      return reportAsset(identity, 'observation', 'observation', record);
    }
  });
  return { registerAsset, contact, subscribe, sink, close: stream.close,
    get connected() { return connected; },
    get gatewayId() { return registeredRun(); },
    stateFor(identity: string) { return cached.get(identity); }
  };
}
