import { setTimeout as delay } from 'node:timers/promises';

export class CoreUnavailable extends Error {}

export async function coreFetch(url: URL, options: RequestInit) {
  // Object uploads can keep making progress for longer than a control request.
  const signal = options.body instanceof Uint8Array ? options.signal : AbortSignal.timeout(10000);
  const response = await fetch(url, { ...options, signal });
  if (response.status >= 500) {
    await response.body?.cancel();
    throw new CoreUnavailable('Core returned ' + response.status);
  }
  return response;
}

export function unavailable(error: unknown) {
  return error instanceof CoreUnavailable || error instanceof TypeError && error.cause !== undefined
    || error instanceof DOMException && error.name === 'TimeoutError';
}

// Keep a failed transfer at the front until Core answers or its run changes.
export function outbox(currentRun: () => string | undefined, ready: () => Promise<void>) {
  let tail = Promise.resolve();
  return function enqueue<T>(send: (run: string, key: string) => Promise<T>): Promise<T> {
    const run = currentRun();
    const key = crypto.randomUUID();
    const result = tail.then(async () => {
      while (run && run === currentRun()) {
        try {
          await ready();
          if (run !== currentRun()) break;
          const value = await send(run, key);
          if (run !== currentRun()) break;
          return value;
        } catch (error) {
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
