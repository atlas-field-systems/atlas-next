import { isDeepStrictEqual } from 'node:util';
import { once } from 'node:events';
import { outbox } from './outbox.ts';
import { createCoreClient, isCoreUnavailable, UnknownGateway } from './core-client.ts';
import { taskSync, type AssetState } from './task-sync.ts';
import { descriptionError, openBindingStore, type AssetBinding } from './binding-store.ts';
import type { AssetFrameSink, AssetRegistrationResult, AssetUpdate } from './asset-frames.ts';
import { commandAvailabilityErrors, fieldlinkReportKinds, isAssetRegistration, protocolVersion, validate, validateAssetReport, validationErrors,
  type AssetRegistration, type CommandAvailability } from '@atlas/protocol';
import { isRecord } from '../shared/record.ts';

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

// max-lines: 278
export async function startCoreLink({ coreUrl, apiKey, path, retryRegistration, event,
  diagnostic = console.error, onAssets }: Options) {
  const assets = openBindingStore(path);
  const core = createCoreClient(coreUrl, apiKey);
  let run: CoreRun;
  function finishRegistration(gatewayId: string, identity: string, binding: AssetBinding) {
    if (registeredRun() !== gatewayId) throw new Error('Core run changed');
    const previous = assets.get(identity);
    assets.finishRegistration(identity, binding);
    if (previous?.assetId !== binding.assetId) {
      receivers.get(identity)?.({ kind: 'welcome', record: { assetId: binding.assetId } });
    }
  }
  const stateAvailable = new EventTarget();
  const cached = new Map<string, AssetState>();
  onAssets?.(() => Array.from(assets.entries(), ([identity, { description }]) => ({
    id: identity, type: description.type, contact: assets.inContact(identity), tasks: cached.get(identity)?.tasks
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
    const assetId = await core.registerAsset(original, gatewayId, key);
    return { assetId, ...original };
  }
  function reportAvailability(identity: string, payload: CommandAvailability) {
    assets.updateAvailability(identity, payload);
    return enqueue((gatewayId, key) =>
      core.sendReport(boundAssetId(identity), 'commandAvailability', payload, { gatewayId, key }));
  }
  type Correction = { key: string; payload: CommandAvailability };
  async function restoreAssets(gatewayId: string, starting: boolean, corrections: Map<string, Correction>) {
    for (const identity of assets.pendingIdentities()) {
      const asset = assets.get(identity);
      if (!asset) continue;
      const binding = await createAsset(gatewayId, identity, asset);
      let correction = corrections.get(binding.assetId);
      if (!correction && !isDeepStrictEqual(binding.availableCommands, asset.availableCommands)) {
        correction = { key: crypto.randomUUID(), payload: { availableCommands: asset.availableCommands } };
        corrections.set(binding.assetId, correction);
      }
      if (correction) {
        // Newer availability waits in the outbox until Core acknowledges this correction.
        const reasons = await core.sendReport(binding.assetId, 'commandAvailability',
          correction.payload, { gatewayId, key: correction.key });
        if (reasons.length) {
          corrections.delete(binding.assetId);
          throw new Error(reasons.join(', '));
        }
      }
      finishRegistration(gatewayId, identity, {
        ...binding, availableCommands: assets.get(identity)?.availableCommands ?? asset.availableCommands
      });
      corrections.delete(binding.assetId);
    }
    // Require writable state even when there were no bindings to restore.
    assets.save();
    if (starting) {
      // The new process has no Asset sockets. Core may still have the old process's last contact report.
      for (const [, { assetId }] of assets.entries()) {
        const asset = await core.readAsset(assetId, gatewayId);
        if (asset.inContact !== false) await core.sendContact(assetId, false, { gatewayId });
      }
    }
  }
  function beginRecovery(previous: string | undefined, starting: boolean) {
    // Publish the shared promise before the first request can complete.
    const ready: Promise<void> = Promise.resolve().then(async () => {
      const corrections = new Map<string, Correction>();
      while (true) {
        try {
          const gatewayId = await core.registerGateway(previous).catch(error => {
            if (!(error instanceof UnknownGateway)) throw error;
            previous = undefined;
            run = { kind: 'registering', ready };
            return core.registerGateway();
          });
          previous = gatewayId;
          if (gatewayId !== assets.gatewayId) {
            corrections.clear();
            assets.startRun(gatewayId);
            for (const controller of watches.values()) controller.abort();
            watches.clear();
            cached.clear();
          }
          run = { kind: 'restoring', gatewayId, ready };
          await restoreAssets(gatewayId, starting, corrections);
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
          } else if (!retryRegistration && !isCoreUnavailable(error)) {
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
  const stream = taskSync(core.openPicture, registeredRun, online => {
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
    const reason = known && descriptionError(known, registration);
    if (reason) {
      diagnostic(`Asset ${known.assetId} registration refused: ${reason}`);
      return { reasons: [reason] };
    }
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
        await core.registerAsset({ assetId: known.assetId }, gatewayId);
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
    return enqueue((gatewayId, key) => core.sendContact(boundAssetId(identity), inContact, { gatewayId, key }));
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
    if (report.kind === 'commandAvailability') return reportAvailability(identity, report.payload);
    return enqueue((gatewayId, key) => core.sendReport(boundAssetId(identity), report.kind, report.payload, { gatewayId, key }));
  }
  const sink = (identity: string): AssetFrameSink => ({
    async report(frameKind, record) {
      if (!isRecord(record) || 'assetId' in record) return ['Invalid Asset record'];
      if (frameKind === 'queue') {
        const asset = assets.get(identity);
        if (!asset) return ['Unknown Asset'];
        const reasons = validate('taskQueue', { ...record, assetId: asset.assetId });
        if (reasons.length) return reasons;
        return enqueue(async (gatewayId, key) => {
          // Recovery can replace the binding while the write waits in the outbox.
          const current = assets.get(identity);
          if (!current) return ['Unknown Asset'];
          return core.sendQueueReport(current.assetId, record, { gatewayId, key });
        });
      }
      if (frameKind === 'taskState') {
        const reasons = validate('taskStateReport', record);
        if (reasons.length) return reasons;
        const { taskId, ...report } = record;
        if (typeof taskId !== 'string') return ['Invalid Task ID'];
        return enqueue(async (gatewayId, key) => {
          const asset = assets.get(identity);
          if (!asset) return ['Unknown Asset'];
          const task = await core.readTask(taskId, gatewayId);
          if (task?.assetId !== asset.assetId) return ['Unknown Task for this Asset'];
          return core.sendTaskReport(taskId, report, { gatewayId, key });
        });
      }
      if (frameKind === 'report') {
        const { kind, payload } = record;
        if (typeof kind !== 'string') return ['Unsupported report kind'];
        return reportAsset(identity, 'report', kind, payload);
      }
      return ['Unknown frame kind'];
    },
    upload(name, bytes) {
      return enqueue((gatewayId, key) => core.uploadObject(name, bytes, { gatewayId, key }));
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
