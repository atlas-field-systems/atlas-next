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
  const signal = options.body instanceof Uint8Array ? options.signal : AbortSignal.timeout(controlTimeoutMs);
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

// max-lines: 103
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

  async function post(route: string, body: unknown, gatewayId?: string, key?: string) {
    return coreFetch(new URL(route, coreUrl), {
      method: 'POST', headers: headers(gatewayId, key), body: JSON.stringify(body)
    });
  }

  async function register(route: string, body: unknown, field: 'gatewayId' | 'assetId', gatewayId?: string,
    key?: string): Promise<string> {
    const response = await post(route, body, gatewayId, key);
    if (!response.ok) throw new Error('Core registration failed: ' + response.status);
    const record = object(await response.json());
    const id = record[field];
    if (typeof id !== 'string' || (field === 'assetId' && !isAssetId(id))) throw new Error('Invalid Core registration');
    return id;
  }

  async function rejection(response: Awaited<ReturnType<typeof coreFetch>>, kind: string): Promise<string[]> {
    if (response.ok) return [];
    const result = object(await response.json());
    for (const value of [result.reasons, result.error]) {
      if (Array.isArray(value) && value.length && value.every(reason => typeof reason === 'string')) return value;
    }
    return [typeof result.error === 'string' ? result.error : 'Core rejected ' + kind + ': ' + response.status];
  }

  type Write = { gatewayId: string; key: string };

  function assetPath(assetId: string) {
    return '/assets/' + assetId;
  }
  function taskPath(taskId: string) {
    return '/tasks/' + encodeURIComponent(taskId);
  }
  function get(path: string, gatewayId: string) {
    return coreFetch(new URL(path, coreUrl), { headers: headers(gatewayId) });
  }

  return {
    registerGateway: (gatewayId?: string) => register('/gateways/registrations', {}, 'gatewayId', gatewayId),
    registerAsset: (registration: AssetRegistration | { assetId: string }, gatewayId: string, key?: string) =>
      register('/registrations', registration, 'assetId', gatewayId, key),
    async sendReport(assetId: string, kind: string, body: unknown, { gatewayId, key }: Write) {
      return rejection(await post(assetPath(assetId) + '/reports/' + kind, body, gatewayId, key),
        kind === 'observation' ? 'observation' : 'report');
    },
    async sendQueueReport(assetId: string, body: unknown, { gatewayId, key }: Write) {
      return rejection(await post(assetPath(assetId) + '/queue/reports', body, gatewayId, key), 'report');
    },
    async sendTaskReport(taskId: string, body: unknown, { gatewayId, key }: Write) {
      return rejection(await post(taskPath(taskId) + '/reports', body, gatewayId, key), 'report');
    },
    async sendContact(assetId: string, inContact: boolean, { gatewayId, key }: { gatewayId: string; key?: string }) {
      const response = await post(assetPath(assetId) + '/reports/contact', { inContact }, gatewayId, key);
      if (!response.ok) throw new Error('Core contact report failed: ' + response.status);
    },
    async readAsset(assetId: string, gatewayId: string) {
      const response = await get(assetPath(assetId), gatewayId);
      if (!response.ok) throw new Error('Core Asset read failed: ' + response.status);
      return object(await response.json());
    },
    async readTask(taskId: string, gatewayId: string) {
      const response = await get(taskPath(taskId), gatewayId);
      if (response.ok) return object(object(await response.json()).task);
    },
    async uploadObject(name: string, bytes: Uint8Array<ArrayBuffer>, { gatewayId, key }: Write) {
      const response = await coreFetch(new URL('/objects?' + new URLSearchParams({ name }), coreUrl), {
        method: 'POST', headers: { ...headers(gatewayId, key), 'content-type': 'application/octet-stream' }, body: bytes
      });
      if (!response.ok) throw new Error('Core upload failed: ' + response.status);
      const { objectId } = object(await response.json());
      if (!isObjectId(objectId)) throw new Error('Invalid Core Object ID');
      return objectId;
    },
    openPicture(gatewayId: string, unknownGateway: (gatewayId: string) => Promise<void>) {
      const socket = new WebSocket(new URL('/events?stream=picture', coreUrl), {
        headers: headers(gatewayId), maxPayload: 0, handshakeTimeout: controlTimeoutMs
      });
      socket.on('unexpected-response', async (_request, response) => {
        try {
          if (response.statusCode === 404 && isUnknownGateway(await json(response))) await unknownGateway(gatewayId);
        } catch (error) {
          console.error('Core event reconnect failed', error);
        } finally {
          response.destroy();
          socket.terminate();
        }
      });
      return socket;
    }
  };
}

export type OpenPicture = ReturnType<typeof createCoreClient>['openPicture'];
