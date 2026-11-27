import { readSettings } from './settings.ts';
import { terminal } from './terminal.ts';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { once } from 'node:events';
import { coreFetch, outbox, unavailable, UnknownGateway } from './outbox.ts';
import { taskSync, type AssetState } from './task-sync.ts';
import { startIp } from './ip.ts';
import { protocolVersion, validate } from '@atlas/protocol';
import { isObject, object } from './json.ts';

export async function runGateway(file: string, interactive: boolean) {
  const { host, port, secret, toleranceMs, coreUrl, apiKey } = readSettings(file);
  const path = file + '.state';
  interface State {
    gatewayId?: string;
    assets: [string, { assetId: string; description: unknown }][];
  }
  const state: State = { assets: [] };
  const attempts = new Map<string, { key: string; description: unknown }>();
  if (existsSync(path)) {
    const stored = object(JSON.parse(readFileSync(path, 'utf8')));
    if (typeof stored.gatewayId !== 'string' || !Array.isArray(stored.assets)) throw new Error('Invalid gateway state');
    state.gatewayId = stored.gatewayId;
    if (stored.attempts !== undefined) {
      if (!Array.isArray(stored.attempts)) throw new Error('Invalid registration attempts');
      for (const pair of stored.attempts as unknown[]) {
        if (!Array.isArray(pair) || typeof pair[0] !== 'string') throw new Error('Invalid identity');
        const attempt = object(pair[1]);
        if (typeof attempt.key !== 'string') throw new Error('Invalid registration key');
        attempts.set(pair[0], { key: attempt.key, description: attempt.description });
      }
    }
    for (const pair of stored.assets as unknown[]) {
      if (!Array.isArray(pair) || typeof pair[0] !== 'string') throw new Error('Invalid identity');
      const item = object(pair[1]);
      if (typeof item.assetId !== 'string') throw new Error('Invalid Asset ID');
      state.assets.push([pair[0], { assetId: item.assetId, description: item.description }]);
    }
  }
  const assets = new Map(state.assets);
  function save() {
    writeFileSync(path + '.tmp', JSON.stringify({ gatewayId: state.gatewayId, assets: [...assets], attempts: [...attempts] }));
    renameSync(path + '.tmp', path);
  }
  function headers(gatewayId = state.gatewayId, key?: string): Record<string, string> {
    return { 'content-type': 'application/json', 'atlas-protocol-version': protocolVersion,
        'atlas-asset-protocol-version': protocolVersion,
        ...(key && { 'idempotency-key': key }),
        ...(apiKey && { authorization: 'Bearer ' + apiKey }),
        ...(gatewayId && { 'atlas-gateway-id': gatewayId }) };
  }
  async function post(route: string, body: unknown, gatewayId = state.gatewayId, key?: string) {
    return coreFetch(new URL(route, coreUrl), {
      method: 'POST',
      headers: headers(gatewayId, key),
      body: JSON.stringify(body)
    });
  }
  async function register(route: string, body: unknown, field: 'gatewayId' | 'assetId', key?: string): Promise<string> {
    let response: Response;
    try {
      response = await post(route, body, state.gatewayId, key);
    } catch (error) {
      if (!(error instanceof UnknownGateway) || field !== 'gatewayId') throw error;
      delete state.gatewayId;
      return register(route, body, field);
    }
    if (!response.ok) throw new Error('Core registration failed: ' + response.status);
    const record = object(await response.json());
    const id: unknown = record[field];
    if (typeof id !== 'string') throw new Error('Invalid Core registration');
    return id;
  }
  const contacts = new Set<string>();
  const stateAvailable = new EventTarget();
  const cached = new Map<string, AssetState>();
  const receivers = new Map<string, (value: AssetState) => void>();
  const watches = new Map<string, AbortController>();
  const enqueue = outbox(() => state.gatewayId, () => registration, recoverRun);
  let connected = false;
  let ipStatus = 'waiting for Core';
  const event = interactive ? terminal(file, () => ({
    gatewayId: state.gatewayId, coreUrl, connected, ipStatus,
    assets: [...assets].map(([id, { description }]) => ({
      id, type: isObject(description) ? description.type : 'unknown',
      contact: contacts.has(id), tasks: cached.get(id)?.tasks
    }))
  })) : () => {};
  async function createAsset(identity: string, description: unknown) {
    const attempt = attempts.get(identity) ?? { key: crypto.randomUUID(), description };
    if (!isDeepStrictEqual(attempt.description, description)) throw new Error('Asset description changed');
    attempts.set(identity, attempt);
    save();
    const run = state.gatewayId;
    const assetId = await register('/registrations', { description }, 'assetId', attempt.key);
    if (state.gatewayId !== run) throw new Error('Core run changed');
    const existing = assets.get(identity);
    if (existing) existing.assetId = assetId;
    else assets.set(identity, { assetId, description });
    attempts.delete(identity);
    save();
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
  async function reportContact(assetId: string, inContact: boolean, run = state.gatewayId, key?: string) {
    const response = await post('/assets/' + assetId + '/reports/contact', { inContact }, run, key);
    if (!response.ok) throw new Error('Core contact report failed: ' + response.status);
  }
  async function identify(starting: boolean) {
    const previous = state.gatewayId;
    state.gatewayId = await register('/gateways/registrations', {}, 'gatewayId');
    if (previous !== state.gatewayId) {
      for (const controller of watches.values()) controller.abort();
      watches.clear();
      cached.clear();
      attempts.clear();
      for (const [identity, asset] of assets) {
        // An out-of-contact Asset supplies its current description when it first joins this run.
        if (contacts.has(identity)) attempts.set(identity, { key: crypto.randomUUID(), description: asset.description });
        else assets.delete(identity);
      }
      save();
    }
    for (const identity of attempts.keys()) {
      const asset = assets.get(identity);
      if (asset) await createAsset(identity, asset.description);
    }
    save();
    if (starting) {
      // The new process has no Asset sockets. Core may still have the old process's last contact report.
      for (const { assetId } of assets.values()) {
        const response = await coreFetch(new URL('/assets/' + assetId, coreUrl), { headers: headers() });
        if (!response.ok) throw new Error('Core Asset read failed: ' + response.status);
        if (object(await response.json()).inContact !== false) await reportContact(assetId, false);
      }
    }
  }
  async function recover(starting = false) {
    while (true) {
      try {
        await identify(starting);
        return;
      } catch (error) {
        if (!interactive && !unavailable(error) && !(error instanceof UnknownGateway)) throw error;
        event('Core registration failed, retrying');
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    }
  }
  let registration = recover(true);
  await registration;
  const subscribe = taskSync(coreUrl, headers, online => {
    if (connected === online) return;
    connected = online;
    event(online ? 'Core connected' : 'Core disconnected');
  }, recoverRun);
  let recovery: Promise<void> | undefined;
  function recoverRun(run: string) {
    if (recovery) return recovery;
    if (run !== state.gatewayId) return registration;
    registration = recovery = restore().finally(() => { recovery = undefined; });
    return recovery;
  }
  async function restore() {
    await recover();
    for (const [identity, asset] of assets) {
      watch(identity, asset.assetId);
      const inContact = contacts.has(identity);
      void enqueue((run, key) => reportContact(asset.assetId, inContact, run, key))
        .catch(error => console.error('Could not restore Asset contact', identity, error));
    }
  }
  function watch(identity: string, assetId: string) {
    const existing = watches.get(identity);
    if (existing) return existing.signal;
    const controller = new AbortController();
    watches.set(identity, controller);
    subscribe(assetId, next => {
      cached.set(identity, next);
      stateAvailable.dispatchEvent(new Event(assetId));
      receivers.get(identity)?.(next);
      event(identity + ' state synchronized');
    }, controller.signal);
    return controller.signal;
  }
  for (const [identity, asset] of assets) watch(identity, asset.assetId);
  startIp(host, port, secret, toleranceMs, async (linkIdentity, description, version, signal) => {
    if (version !== protocolVersion) {
      return [`Asset Protocol version mismatch: expected ${protocolVersion}, received ${typeof version === 'string' ? version : '(missing)'}`];
    }
    const reasons = validate('assetDescription', description);
    if (reasons.length) return reasons;
    await registration;
    const known = assets.get(linkIdentity);
    if (known && !isDeepStrictEqual(known.description, description)) throw new Error('Asset description changed');
    if (known && cached.has(linkIdentity)) return;
    const run = state.gatewayId;
    let assetId: string;
    try {
      assetId = known ? await register('/registrations', { assetId: known.assetId }, 'assetId')
        : await createAsset(linkIdentity, description);
    } catch (error) {
      if (!(error instanceof UnknownGateway) || !run) throw error;
      await recoverRun(run);
      throw new Error('Core run changed');
    }
    if (state.gatewayId !== run) throw new Error('Core run changed');
    const watchSignal = watch(linkIdentity, assetId);
    if (!cached.has(linkIdentity)) {
      await once(stateAvailable, assetId, { signal: AbortSignal.any([signal, watchSignal]) });
    }
  }, async (identity, inContact) => {
    const asset = assets.get(identity);
    if (!asset) throw new Error('Unknown Asset');
    if (inContact) contacts.add(identity);
    else contacts.delete(identity);
    event(identity + (inContact ? ' in contact' : ' out of contact'));
    await enqueue((run, key) => reportContact(asset.assetId, inContact, run, key));
  }, (identity, deliver, signal) => {
    receivers.set(identity, deliver);
    const current = cached.get(identity);
    if (current) deliver(current);
    signal.addEventListener('abort', () => {
      if (receivers.get(identity) === deliver) receivers.delete(identity);
    }, { once: true });
  }, identity => ({
    async report(frameKind, record) {
      if (!isObject(record) || 'assetId' in record) return ['Invalid Asset record'];
      const asset = assets.get(identity);
      if (!asset) return ['Unknown Asset'];
      let route: string;
      let body: unknown = record;
      let taskPath: string | undefined;
      if (frameKind === 'queue') {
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
        if (kind !== 'position' && kind !== 'battery' && kind !== 'setting') return ['Unsupported report kind'];
        const reasons = validate(kind, payload);
        if (reasons.length) return reasons;
        route = '/reports/' + kind;
        body = payload;
      } else return ['Unknown frame kind'];
      return enqueue(async (run, key) => {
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
      const asset = assets.get(identity);
      if (!asset) throw new Error('Unknown Asset');
      return enqueue(async (run, key) => rejection(await post('/assets/' + asset.assetId + '/reports/observation', record, run, key), 'observation'));
    }
  }), address => {
    ipStatus = 'listening on ' + address.address + ':' + address.port;
    if (interactive) event('IP ' + ipStatus);
    else console.log(JSON.stringify(address));
  });
}
