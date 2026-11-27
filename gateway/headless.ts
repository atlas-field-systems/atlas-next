import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { startIp } from './ip.ts';
import { protocolVersion, validate } from '@atlas/protocol';
import { isObject } from './json.ts';

function object(value: unknown): Record<string, unknown> {
  if (!isObject(value)) throw new Error('Expected an object');
  return value;
}
const file = process.argv[2];
const settings = object(JSON.parse(readFileSync(file, 'utf8')));
const { host, port, secret } = object(settings.ip);
if (typeof host !== 'string' || typeof port !== 'number' || !Number.isInteger(port) || typeof secret !== 'string'
    || typeof settings.coreUrl !== 'string' || typeof settings.apiKey !== 'string') {
  throw new Error('Invalid gateway settings');
}
const path = file + '.state';
const { coreUrl, apiKey } = settings;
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
async function post(route: string, body: BodyInit, contentType: string) {
  return fetch(new URL(route, coreUrl), {
    method: 'POST', signal: AbortSignal.timeout(10000),
    headers: { 'content-type': contentType, 'atlas-protocol-version': protocolVersion,
      'atlas-asset-protocol-version': protocolVersion,
      ...(apiKey && { authorization: 'Bearer ' + apiKey }),
      ...(state.gatewayId && { 'atlas-gateway-id': state.gatewayId }) },
    body
  });
}
async function register(route: string, body: unknown, field: 'gatewayId' | 'assetId') {
  const response = await post(route, JSON.stringify(body), 'application/json');
  if (!response.ok) throw new Error('Core registration failed: ' + response.status);
  const record = object(await response.json());
  const id: unknown = record[field];
  if (typeof id !== 'string') throw new Error('Invalid Core registration');
  return id;
}
state.gatewayId = await register('/gateways/registrations', {}, 'gatewayId');
save();
startIp(host, port, secret, async (linkIdentity, description) => {
  const reasons = validate('assetDescription', description);
  if (reasons.length) throw new Error(reasons.join(', '));
  const known = assets.get(linkIdentity);
  if (known && !isDeepStrictEqual(known.description, description)) throw new Error('Asset description changed');
  const assetId = await register('/registrations', known ? { assetId: known.assetId } : { description }, 'assetId');
  assets.set(linkIdentity, { assetId, description });
  save();
  return { wantedOrder: [], tasks: [], settings: [] };
}, identity => ({
  async upload(name, bytes) {
    const response = await post('/objects?' + new URLSearchParams({ name }), bytes, 'application/octet-stream');
    if (!response.ok) throw new Error('Core request failed: ' + response.status);
    const { objectId } = object(await response.json());
    if (typeof objectId !== 'string') throw new Error('Invalid Core Object ID');
    return objectId;
  },
  async observe(record) {
    const asset = assets.get(identity);
    if (!asset) throw new Error('Unknown Asset');
    const response = await post('/assets/' + asset.assetId + '/reports/observation', JSON.stringify(record), 'application/json');
    if (!response.ok) throw new Error('Core request failed: ' + response.status);
  },
  async report(record) {
    if (!isObject(record) || 'assetId' in record) return ['Invalid report'];
    const { kind, payload } = record;
    if (kind !== 'position' && kind !== 'battery' && kind !== 'setting') return ['Unsupported report kind'];
    const asset = assets.get(identity);
    if (!asset) return ['Unknown Asset'];
    const reasons = validate(kind, payload);
    if (reasons.length) return reasons;
    const response = await post('/assets/' + asset.assetId + '/reports/' + kind, JSON.stringify(payload), 'application/json');
    if (response.ok) return [];
    const result = object(await response.json());
    return [typeof result.error === 'string' ? result.error : 'Core rejected report'];
  }
}));
