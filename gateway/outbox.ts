import { isRecord } from '../shared/record.ts';
import { setTimeout as delay } from 'node:timers/promises';

export function isUnknownGateway(body: unknown) {
  return isRecord(body) && body.error === 'Unknown gateway';
}

export class UnknownGateway extends Error {}

export class CoreUnavailable extends Error {}

export async function coreFetch(url: URL, options: RequestInit) {
  // Object uploads can keep making progress for longer than a control request.
  const signal = options.body instanceof Uint8Array ? options.signal : AbortSignal.timeout(10000);
  const response = await fetch(url, { ...options, signal });
  if (response.status >= 500) {
    await response.body?.cancel();
    throw new CoreUnavailable('Core returned ' + response.status);
  }
  if (response.status === 404 && new Headers(options.headers).has('atlas-gateway-id')) {
    const body: unknown = await response.clone().json().catch(() => undefined);
    if (isUnknownGateway(body)) {
      throw new UnknownGateway('Unknown gateway');
    }
  }
  return response;
}

export function unavailable(error: unknown) {
  return error instanceof CoreUnavailable || error instanceof TypeError && error.cause !== undefined
    || error instanceof DOMException && error.name === 'TimeoutError';
}

// Keep a failed transfer at the front until Core answers or its run changes.
export function outbox(currentRun: () => string | undefined, ready: () => Promise<string>,
  recover: (run: string) => Promise<void>) {
  let tail = Promise.resolve();
  return function enqueue<T>(send: (run: string, key: string) => Promise<T>): Promise<T> {
    const run = currentRun();
    const key = crypto.randomUUID();
    const result = tail.then(async () => {
      while (run && run === currentRun()) {
        try {
          if (await ready() !== run || run !== currentRun()) break;
          const value = await send(run, key);
          if (run !== currentRun()) break;
          return value;
        } catch (error) {
          if (error instanceof UnknownGateway) {
            await recover(run);
            continue;
          }
          if (!unavailable(error)) throw error;
          await delay(500);
        }
      }
      throw new Error('Core run changed');
    });
    tail = result.then(() => {}, () => {});
    return result;
  };
}
