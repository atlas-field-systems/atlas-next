import { setTimeout as delay } from 'node:timers/promises';
import { isCoreUnavailable, UnknownGateway, type CoreClient, type RunClient } from './core-client.ts';

interface Options {
  core: CoreClient;
  savedId?: string;
  retryRegistration: boolean;
  event(message: string): void;
  restore(client: RunClient, starting: boolean): Promise<void>;
}

interface Run {
  client: RunClient;
  lifetime: AbortController;
  tail: Promise<void>;
}

type State =
  | { kind: 'registering'; run?: Run; ready: Promise<void> }
  | { kind: 'restoring'; run: Run; ready: Promise<void> }
  | { kind: 'ready'; run: Run }
  | { kind: 'failed'; run?: Run; error: unknown };

// Registration may keep retrying after the old Run ends. Its writers must stop immediately.
async function waitForRegistration(ready: Promise<void>, signal?: AbortSignal) {
  if (!signal) return ready;
  signal.throwIfAborted();
  const ended = Promise.withResolvers<void>();
  const stop = () => ended.reject(signal.reason);
  signal.addEventListener('abort', stop, { once: true });
  try { await Promise.race([ready, ended.promise]); }
  finally { signal.removeEventListener('abort', stop); }
}

export class CoreRun {
  private readonly options: Options;
  private state: State;

  constructor(options: Options) {
    this.options = options;
    this.state = this.registering();
  }

  get gatewayId() { return this.state.run?.client.gatewayId; }

  async ready(signal?: AbortSignal) {
    while (this.state.kind !== 'ready') {
      if (this.state.kind === 'failed') throw this.state.error;
      await waitForRegistration(this.state.ready, signal);
    }
    return this.state.run.client;
  }

  private registering(run?: Run) {
    // The Picture stream and HTTP requests must see the same pending registration.
    const ready: Promise<void> = Promise.resolve().then(() => this.restore(ready, run));
    return { kind: 'registering' as const, run, ready };
  }

  private async restore(ready: Promise<void>, run?: Run) {
    const starting = !run;
    let previous = run?.client.gatewayId ?? this.options.savedId;
    while (true) {
      try {
        const gatewayId = await this.options.core.registerGateway(previous);
        if (run?.client.gatewayId !== gatewayId) {
          run?.lifetime.abort(new Error('Core run changed'));
          const lifetime = new AbortController();
          run = { client: this.options.core.forRun(gatewayId, lifetime.signal), lifetime, tail: Promise.resolve() };
        }
        previous = gatewayId;
        this.state = { kind: 'restoring', run, ready };
        await this.options.restore(run.client, starting);
        this.state = { kind: 'ready', run };
        return;
      } catch (error) {
        if (error instanceof UnknownGateway && previous) {
          const duringRestore = this.state.kind === 'restoring';
          run?.lifetime.abort(new Error('Core run changed'));
          previous = undefined;
          run = undefined;
          this.state = { kind: 'registering', ready };
          if (!duringRestore) continue;
        } else if (!this.options.retryRegistration && !isCoreUnavailable(error)) {
          this.state = { kind: 'failed', run, error };
          throw error;
        }
        this.options.event('Core registration failed, retrying');
        await delay(1000);
      }
    }
  }

  private async recover(client: RunClient) {
    if (this.state.run?.client !== client) return;
    if (this.state.kind === 'ready' || this.state.kind === 'failed') {
      this.state = this.registering(this.state.run);
    }
    await this.state.ready;
  }

  openPicture = () => {
    const client = this.state.run?.client;
    return client?.openPicture(() => this.recover(client));
  };

  async register<T>(bind: (client: RunClient) => Promise<T>) {
    const client = await this.ready();
    client.signal.throwIfAborted();
    try {
      const value = await bind(client);
      client.signal.throwIfAborted();
      return value;
    } catch (error) {
      if (!(error instanceof UnknownGateway)) throw error;
      await waitForRegistration(this.recover(client), client.signal);
      throw new Error('Core run changed');
    }
  }

  write<T>(send: (client: RunClient, key: string) => Promise<T>): Promise<T> {
    const run = this.state.run;
    if (!run) return Promise.reject(new Error('Core run changed'));
    const { client } = run;
    const key = crypto.randomUUID();
    const result = run.tail.then(async () => {
      while (true) {
        client.signal.throwIfAborted();
        await this.ready(client.signal);
        client.signal.throwIfAborted();
        try {
          const value = await send(client, key);
          client.signal.throwIfAborted();
          return value;
        } catch (error) {
          client.signal.throwIfAborted();
          if (error instanceof UnknownGateway) await waitForRegistration(this.recover(client), client.signal);
          else if (isCoreUnavailable(error)) await delay(500);
          else throw error;
        }
      }
    });
    // Core keeps one receipt per gateway. Only an acknowledged write or a refusal releases the next.
    run.tail = result.then(() => {}, () => {});
    return result;
  }
}
