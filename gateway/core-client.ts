import { json } from 'node:stream/consumers';
import { WebSocket } from 'ws';
import { isRecord } from '../shared/record.ts';
import { isAssetId, isObjectId, protocolVersion, type AssetRegistration } from '@atlas/protocol';
import { object } from './json.ts';

const controlTimeoutMs = 10000;

function isUnknownGateway(body: unknown) {
  return isRecord(body) && body.error === 'Unknown gateway';
}

export class UnknownGateway extends Error {}

class CoreUnavailable extends Error {}

async function coreFetch(url: URL, options: RequestInit) {
  // Object uploads can keep making progress for longer than a control request.
  const signal = options.body instanceof Uint8Array ? options.signal
    : AbortSignal.any([AbortSignal.timeout(controlTimeoutMs), ...options.signal ? [options.signal] : []]);
  const response = await fetch(url, { ...options, signal });
  if (response.status >= 500) {
    await response.body?.cancel();
    throw new CoreUnavailable('Core returned ' + response.status);
  }
  let parsed: Promise<unknown> | undefined;
  const readBody = () => (parsed ??= response.json());
  if (response.status === 404 && new Headers(options.headers).has('atlas-gateway-id')) {
    const body: unknown = await readBody().catch(error => {
      if (isCoreUnavailable(error)) throw error;
    });
    if (isUnknownGateway(body)) throw new UnknownGateway('Unknown gateway');
  }
  return { status: response.status, ok: response.ok, json: readBody };
}

export function isCoreUnavailable(error: unknown) {
  return error instanceof CoreUnavailable || error instanceof TypeError && error.cause !== undefined
    || error instanceof DOMException && error.name === 'TimeoutError';
}

function openPicture(coreUrl: string, headers: Record<string, string>, signal: AbortSignal,
  unknownGateway: () => Promise<void>) {
  const socket = new WebSocket(new URL('/events?stream=picture', coreUrl), {
    headers, maxPayload: 0, handshakeTimeout: controlTimeoutMs
  });
  const stop = () => socket.terminate();
  signal.addEventListener('abort', stop, { once: true });
  socket.once('close', () => signal.removeEventListener('abort', stop));
  socket.on('unexpected-response', async (_request, response) => {
    try {
      if (response.statusCode === 404 && isUnknownGateway(await json(response))) await unknownGateway();
    } catch (error) {
      console.error('Core event reconnect failed', error);
    } finally {
      response.destroy();
      socket.terminate();
    }
  });
  return socket;
}

async function rejection(response: Awaited<ReturnType<typeof coreFetch>>, kind: string): Promise<string[]> {
  if (response.ok) return [];
  const result = object(await response.json());
  for (const value of [result.reasons, result.error]) {
    if (Array.isArray(value) && value.length && value.every(reason => typeof reason === 'string')) return value;
  }
  return [typeof result.error === 'string' ? result.error : 'Core rejected ' + kind + ': ' + response.status];
}

export function createCoreClient(coreUrl: string, apiKey: string) {
  function headers(gatewayId?: string, key?: string): Record<string, string> {
    return {
      'content-type': 'application/json',
      'atlas-protocol-version': protocolVersion,
      'atlas-asset-protocol-version': protocolVersion,
      ...(key && { 'idempotency-key': key }),
      ...(apiKey && { authorization: 'Bearer ' + apiKey }),
      ...(gatewayId && { 'atlas-gateway-id': gatewayId })
    };
  }

  function post(route: string, body: unknown, gatewayId?: string, key?: string, signal?: AbortSignal) {
    return coreFetch(new URL(route, coreUrl), {
      method: 'POST', headers: headers(gatewayId, key), body: JSON.stringify(body), signal
    });
  }

  async function register(route: string, body: unknown, field: 'gatewayId' | 'assetId', gatewayId?: string,
    key?: string, signal?: AbortSignal): Promise<string> {
    const response = await post(route, body, gatewayId, key, signal);
    if (!response.ok) throw new Error('Core registration failed: ' + response.status);
    const record = object(await response.json());
    const id = record[field];
    if (typeof id !== 'string' || (field === 'assetId' && !isAssetId(id))) throw new Error('Invalid Core registration');
    return id;
  }

  return {
    registerGateway: (gatewayId?: string) => register('/gateways/registrations', {}, 'gatewayId', gatewayId),
    forRun(gatewayId: string, signal: AbortSignal) {
      const get = (path: string) => coreFetch(new URL(path, coreUrl), { headers: headers(gatewayId), signal });
      const write = (path: string, body: unknown, key?: string) => post(path, body, gatewayId, key, signal);
      const taskPath = (taskId: string) => '/tasks/' + encodeURIComponent(taskId);
      return {
        gatewayId, signal,
        openPicture: (unknownGateway: () => Promise<void>) => openPicture(coreUrl, headers(gatewayId), signal, unknownGateway),
        registerAsset: (registration: AssetRegistration | { assetId: string }, key?: string) =>
          register('/registrations', registration, 'assetId', gatewayId, key, signal),
        async sendReport(assetId: string, kind: string, body: unknown, key: string) {
          return rejection(await write('/assets/' + assetId + '/reports/' + kind, body, key),
            kind === 'observation' ? 'observation' : 'report');
        },
        async sendQueueReport(assetId: string, body: unknown, key: string) {
          return rejection(await write('/assets/' + assetId + '/queue/reports', body, key), 'report');
        },
        async sendTaskReport(taskId: string, body: unknown, key: string) {
          return rejection(await write(taskPath(taskId) + '/reports', body, key), 'report');
        },
        async sendContact(assetId: string, inContact: boolean, key?: string) {
          const response = await write('/assets/' + assetId + '/reports/contact', { inContact }, key);
          if (!response.ok) throw new Error('Core contact report failed: ' + response.status);
        },
        async readAsset(assetId: string) {
          const response = await get('/assets/' + assetId);
          if (!response.ok) throw new Error('Core Asset read failed: ' + response.status);
          return object(await response.json());
        },
        async readTask(taskId: string) {
          const response = await get(taskPath(taskId));
          if (response.ok) return object(object(await response.json()).task);
        },
        async uploadObject(name: string, bytes: Uint8Array<ArrayBuffer>, key: string) {
          const response = await coreFetch(new URL('/objects?' + new URLSearchParams({ name }), coreUrl), {
            method: 'POST', headers: { ...headers(gatewayId, key), 'content-type': 'application/octet-stream' }, body: bytes, signal
          });
          if (!response.ok) throw new Error('Core upload failed: ' + response.status);
          const { objectId } = object(await response.json());
          if (!isObjectId(objectId)) throw new Error('Invalid Core Object ID');
          return objectId;
        }
      };
    }
  };
}

export type CoreClient = ReturnType<typeof createCoreClient>;
export type RunClient = ReturnType<CoreClient['forRun']>;
