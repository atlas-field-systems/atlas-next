import { setTimeout as delay } from 'node:timers/promises';
import { isCoreUnavailable, UnknownGateway } from './core-client.ts';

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
          if (!isCoreUnavailable(error)) throw error;
          await delay(500);
        }
      }
      throw new Error('Core run changed');
    });
    tail = result.then(() => {}, () => {});
    return result;
  };
}
