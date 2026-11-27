import { readSettings } from './settings.ts';
import { terminal } from './terminal.ts';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { taskSync } from './task-sync.ts';
import { startIp } from './ip.ts';
import { protocolVersion, validate } from '@atlas/protocol';
import { isObject } from './json.ts';

function object(value: unknown): Record<string, unknown> {
  if (!isObject(value)) throw new Error('Expected an object');
  return value;
}
export async function runGateway(file: string, interactive: boolean) {
  const { host, port, secret, toleranceMs, coreUrl, apiKey } = readSettings(file);
  const path = file + '.state';
  interface State {
    gatewayId?: string;
    assets: [string, { assetId: string; description: unknown }][];
  }
  const state: State = { assets: [] };
  if (existsSync(path)) {
    const stored = object(JSON.parse(readFileSync(path, 'utf8')));
    if (typeof stored.gatewayId !== 'string' || !Array.isArray(stored.assets)) throw new Error('Invalid gateway state');
    state.gatewayId = stored.gatewayId;
    for (const pair of stored.assets as unknown[]) {
      if (!Array.isArray(pair) || typeof pair[0] !== 'string') throw new Error('Invalid identity');
      const item = object(pair[1]);
      if (typeof item.assetId !== 'string') throw new Error('Invalid Asset ID');
      state.assets.push([pair[0], { assetId: item.assetId, description: item.description }]);
    }
  }
  const assets = new Map(state.assets);
  function save() {
    writeFileSync(path + '.tmp', JSON.stringify({ gatewayId: state.gatewayId, assets: [...assets] }));
    renameSync(path + '.tmp', path);
  }
  function headers(): Record<string, string> {
    return { 'content-type': 'application/json', 'atlas-protocol-version': protocolVersion,
        'atlas-asset-protocol-version': protocolVersion,
        ...(apiKey && { authorization: 'Bearer ' + apiKey }),
        ...(state.gatewayId && { 'atlas-gateway-id': state.gatewayId }) };
  }
  async function post(route: string, body: unknown) {
    return fetch(new URL(route, coreUrl), {
      method: 'POST', signal: AbortSignal.timeout(10000),
      headers: headers(),
      body: JSON.stringify(body)
    });
  }
  async function register(route: string, body: unknown, field: 'gatewayId' | 'assetId') {
    const response = await post(route, body);
    if (!response.ok) throw new Error('Core registration failed: ' + response.status);
    const record = object(await response.json());
    const id: unknown = record[field];
    if (typeof id !== 'string') throw new Error('Invalid Core registration');
    return id;
  }
  const contacts = new Set<string>();
  const tasks = new Map<string, unknown[]>();
  let connected = false;
  let ipStatus = 'waiting for Core';
  const event = interactive ? terminal(file, () => ({
    gatewayId: state.gatewayId, coreUrl, connected, ipStatus,
    assets: [...assets].map(([id, { description }]) => ({
      id, type: isObject(description) ? description.type : 'unknown',
      contact: contacts.has(id), tasks: tasks.get(id)
    }))
  })) : () => {};
  while (true) {
    try {
      state.gatewayId = await register('/gateways/registrations', {}, 'gatewayId');
      break;
    } catch (error) {
      if (!interactive) throw error;
      event('Core registration failed, retrying');
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
  }
  save();
  const subscribe = taskSync(coreUrl, headers(), online => {
    if (connected === online) return;
    connected = online;
    event(online ? 'Core connected' : 'Core disconnected');
  });
  startIp(host, port, secret, toleranceMs, async (linkIdentity, description) => {
    const reasons = validate('assetDescription', description);
    if (reasons.length) throw new Error(reasons.join(', '));
    const known = assets.get(linkIdentity);
    if (known && !isDeepStrictEqual(known.description, description)) throw new Error('Asset description changed');
    const assetId = await register('/registrations', known ? { assetId: known.assetId } : { description }, 'assetId');
    assets.set(linkIdentity, { assetId, description });
    save();
  }, async (identity, inContact) => {
    const asset = assets.get(identity);
    if (!asset) throw new Error('Unknown Asset');
    if (inContact) contacts.add(identity);
    else contacts.delete(identity);
    event(identity + (inContact ? ' in contact' : ' out of contact'));
    const response = await post('/assets/' + asset.assetId + '/reports/contact', { inContact });
    if (!response.ok) throw new Error('Core contact report failed: ' + response.status);
  }, (identity, deliver, signal) => {
    const asset = assets.get(identity);
    if (asset) subscribe(asset.assetId, next => {
      tasks.set(identity, next.tasks);
      deliver(next);
      event(identity + ' state synchronized');
    }, signal);
  }, identity => ({
    async report(frameKind, record) {
      if (!isObject(record) || 'assetId' in record) return ['Invalid Asset record'];
      const asset = assets.get(identity);
      if (!asset) return ['Unknown Asset'];
      let response: Response;
      if (frameKind === 'queue') {
        const reasons = validate('taskQueue', { ...record, assetId: asset.assetId });
        if (reasons.length) return reasons;
        response = await post('/assets/' + asset.assetId + '/queue/reports', record);
      } else if (frameKind === 'taskState') {
        const reasons = validate('taskStateReport', record);
        if (reasons.length) return reasons;
        const { taskId, ...body } = record;
        if (typeof taskId !== 'string') return ['Invalid Task ID'];
        const taskPath = '/tasks/' + encodeURIComponent(taskId);
        const lookup = await fetch(new URL(taskPath, coreUrl), { headers: headers(), signal: AbortSignal.timeout(10000) });
        if (!lookup.ok || object(object(await lookup.json()).task).assetId !== asset.assetId) {
          return ['Unknown Task for this Asset'];
        }
        response = await post(taskPath + '/reports', body);
      } else if (frameKind === 'report') {
        const { kind, payload } = record;
        if (kind !== 'position' && kind !== 'battery' && kind !== 'setting') return ['Unsupported report kind'];
        const reasons = validate(kind, payload);
        if (reasons.length) return reasons;
        response = await post('/assets/' + asset.assetId + '/reports/' + kind, payload);
      } else return ['Unknown frame kind'];
      if (response.ok) return [];
      const result = object(await response.json());
      return [typeof result.error === 'string' ? result.error : 'Core rejected report'];
    },
    async upload(name, bytes) {
      const response = await fetch(new URL('/objects?' + new URLSearchParams({ name }), coreUrl), {
        method: 'POST', signal: AbortSignal.timeout(10000),
        headers: { ...headers(), 'content-type': 'application/octet-stream' }, body: bytes
      });
      if (!response.ok) throw new Error('Core upload failed: ' + response.status);
      const { objectId } = object(await response.json());
      if (typeof objectId !== 'string') throw new Error('Invalid Core Object ID');
      return objectId;
    },
    async observe(record) {
      const asset = assets.get(identity);
      if (!asset) throw new Error('Unknown Asset');
      const response = await post('/assets/' + asset.assetId + '/reports/observation', record);
      if (!response.ok) throw new Error('Core observation failed: ' + response.status);
    }
  }), address => {
    ipStatus = 'listening on ' + address.address + ':' + address.port;
    if (interactive) event('IP ' + ipStatus);
    else console.log(JSON.stringify(address));
  });
}
