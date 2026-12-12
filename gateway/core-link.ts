import { isDeepStrictEqual } from 'node:util';
import { once } from 'node:events';
import { CoreRun } from './core-run.ts';
import { createCoreClient, type RunClient } from './core-client.ts';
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

type Bindings = ReturnType<typeof openBindingStore>;
type Correction = { key: string; payload: CommandAvailability };

async function createAsset(core: RunClient, assets: Bindings, identity: string, registration: AssetRegistration) {
  const { key, ...original } = assets.beginRegistration(identity, registration);
  const assetId = await core.registerAsset(original, key);
  return { assetId, ...original };
}

function assetSessions(event: Options['event']) {
  const stateAvailable = new EventTarget();
  const cached = new Map<string, AssetState>();
  const receivers = new Map<string, (update: AssetUpdate) => void>();
  const watches = new Map<string, AbortController>();

  function watch(stream: ReturnType<typeof taskSync>, identity: string, assetId: string) {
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
  return {
    watch,
    stateFor: (identity: string) => cached.get(identity),
    reset() {
      for (const controller of watches.values()) controller.abort();
      watches.clear();
      cached.clear();
    },
    welcome(identity: string, assetId: string) {
      receivers.get(identity)?.({ kind: 'welcome', record: { assetId } });
    },
    async waitForState(stream: ReturnType<typeof taskSync>, identity: string, assetId: string, signal: AbortSignal) {
      const watchSignal = watch(stream, identity, assetId);
      if (!cached.has(identity)) await once(stateAvailable, assetId, { signal: AbortSignal.any([signal, watchSignal]) });
    },
    subscribe(identity: string, deliver: (update: AssetUpdate) => void, signal: AbortSignal) {
      receivers.set(identity, deliver);
      const current = cached.get(identity);
      if (current) deliver({ kind: 'state', record: current });
      signal.addEventListener('abort', () => {
        if (receivers.get(identity) === deliver) receivers.delete(identity);
      }, { once: true });
    }
  };
}

function restoreBindings(assets: Bindings, sessions: ReturnType<typeof assetSessions>) {
  const corrections = new Map<string, Correction>();
  return async (core: RunClient, starting: boolean) => {
    if (core.gatewayId !== assets.gatewayId) {
      assets.startRun(core.gatewayId);
      corrections.clear();
      sessions.reset();
    }
    for (const identity of assets.pendingIdentities()) {
      const asset = assets.get(identity);
      if (!asset) continue;
      const binding = await createAsset(core, assets, identity, asset);
      let correction = corrections.get(binding.assetId);
      if (!correction && !isDeepStrictEqual(binding.availableCommands, asset.availableCommands)) {
        correction = { key: crypto.randomUUID(), payload: { availableCommands: asset.availableCommands } };
        corrections.set(binding.assetId, correction);
      }
      if (correction) {
        // Newer availability waits in the queue until Core acknowledges this correction.
        const reasons = await core.sendReport(binding.assetId, 'commandAvailability', correction.payload, correction.key);
        if (reasons.length) {
          corrections.delete(binding.assetId);
          throw new Error(reasons.join(', '));
        }
      }
      assets.finishRegistration(identity, {
        ...binding, availableCommands: assets.get(identity)?.availableCommands ?? asset.availableCommands
      });
      if (asset.assetId !== binding.assetId) sessions.welcome(identity, binding.assetId);
      corrections.delete(binding.assetId);
    }
    // Require writable state even when there were no bindings to restore.
    assets.save();
    if (starting) {
      // The new process has no Asset sockets. Core may still have the old process's last contact report.
      for (const [, { assetId }] of assets.entries()) {
        const asset = await core.readAsset(assetId);
        if (asset.inContact !== false) await core.sendContact(assetId, false);
      }
    }
  };
}

function assetReports(assets: Bindings, run: CoreRun, diagnostic: (message: string) => void) {
  function boundAssetId(identity: string) {
    const asset = assets.get(identity);
    if (!asset) throw new Error('Unknown Asset');
    return asset.assetId;
  }
  function contact(identity: string, inContact: boolean) {
    assets.setContact(identity, inContact);
    return run.write((core, key) => core.sendContact(boundAssetId(identity), inContact, key));
  }
  function reportAvailability(identity: string, payload: CommandAvailability) {
    assets.updateAvailability(identity, payload);
    return run.write((core, key) => core.sendReport(boundAssetId(identity), 'commandAvailability', payload, key));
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
    return run.write((core, key) => core.sendReport(boundAssetId(identity), report.kind, report.payload, key));
  }
  const sink = (identity: string): AssetFrameSink => ({
    async report(frameKind, record) {
      if (!isRecord(record) || 'assetId' in record) return ['Invalid Asset record'];
      if (frameKind === 'queue') {
        const asset = assets.get(identity);
        if (!asset) return ['Unknown Asset'];
        const reasons = validate('taskQueue', { ...record, assetId: asset.assetId });
        if (reasons.length) return reasons;
        return run.write(async (core, key) => {
          // Recovery can replace the binding while the write waits.
          const current = assets.get(identity);
          if (!current) return ['Unknown Asset'];
          return core.sendQueueReport(current.assetId, record, key);
        });
      }
      if (frameKind === 'taskState') {
        const reasons = validate('taskStateReport', record);
        if (reasons.length) return reasons;
        const { taskId, ...report } = record;
        if (typeof taskId !== 'string') return ['Invalid Task ID'];
        return run.write(async (core, key) => {
          const asset = assets.get(identity);
          if (!asset) return ['Unknown Asset'];
          const task = await core.readTask(taskId);
          if (task?.assetId !== asset.assetId) return ['Unknown Task for this Asset'];
          return core.sendTaskReport(taskId, report, key);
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
      return run.write((core, key) => core.uploadObject(name, bytes, key));
    },
    observe(record) {
      return reportAsset(identity, 'observation', 'observation', record);
    }
  });
  return { contact, reportAvailability, sink };
}

export async function startCoreLink({ coreUrl, apiKey, path, retryRegistration, event,
  diagnostic = console.error, onAssets }: Options) {
  const assets = openBindingStore(path);
  const sessions = assetSessions(event);
  onAssets?.(() => Array.from(assets.entries(), ([identity, { description }]) => ({
    id: identity, type: description.type, contact: assets.inContact(identity), tasks: sessions.stateFor(identity)?.tasks
  })));
  const restore = restoreBindings(assets, sessions);
  const run = new CoreRun({
    core: createCoreClient(coreUrl, apiKey), savedId: assets.gatewayId, retryRegistration, event,
    async restore(core, starting) {
      await restore(core, starting);
      if (starting) return;
      for (const [identity, asset] of assets.entries()) {
        sessions.watch(stream, identity, asset.assetId);
        void contact(identity, assets.inContact(identity))
          .catch(error => console.error('Could not restore Asset contact', identity, error));
      }
    }
  });
  const { contact, sink, reportAvailability } = assetReports(assets, run, diagnostic);
  await run.ready();
  let connected = false;
  const stream = taskSync(run.openPicture, online => {
    if (connected === online) return;
    connected = online;
    event(online ? 'Core connected' : 'Core disconnected');
  }, diagnostic);
  for (const [identity, asset] of assets.entries()) sessions.watch(stream, identity, asset.assetId);
  async function registerAsset(identity: string, registration: unknown, version: unknown, signal: AbortSignal): Promise<AssetRegistrationResult> {
    if (version !== protocolVersion) {
      return { reasons: [`Asset Protocol version mismatch: expected ${protocolVersion}, received ${typeof version === 'string' ? version : '(missing)'}`] };
    }
    if (!isAssetRegistration(registration)) return { reasons: validationErrors(isAssetRegistration) };
    const { description, availableCommands } = registration;
    const reasons = commandAvailabilityErrors(description, registration);
    if (reasons.length) return { reasons };
    return run.register(async core => {
      const known = assets.get(identity);
      const reason = known && descriptionError(known, registration);
      if (reason) {
        diagnostic(`Asset ${known.assetId} registration refused: ${reason}`);
        return { reasons: [reason] };
      }
      if (known && sessions.stateFor(identity)) {
        // A returning Asset can use its last Task state while Core is offline.
        void reportAvailability(identity, { availableCommands })
          .then(reasons => { if (reasons.length) throw new Error(reasons.join(', ')); })
          .catch(error => console.error('Could not report Asset Command availability', identity, error));
        return { assetId: known.assetId };
      }
      let asset: AssetBinding;
      if (known) {
        await core.registerAsset({ assetId: known.assetId });
        core.signal.throwIfAborted();
        asset = known;
      } else {
        asset = await createAsset(core, assets, identity, registration);
        core.signal.throwIfAborted();
        assets.finishRegistration(identity, asset);
      }
      if (known || !isDeepStrictEqual(asset.availableCommands, availableCommands)) {
        const reasons = await reportAvailability(identity, { availableCommands });
        if (reasons.length) return { reasons };
      }
      await sessions.waitForState(stream, identity, asset.assetId, signal);
      return { assetId: asset.assetId };
    });
  }
  return { registerAsset, contact, subscribe: sessions.subscribe, sink, close: stream.close,
    get connected() { return connected; },
    get gatewayId() { return run.gatewayId; },
    stateFor: sessions.stateFor
  };
}
