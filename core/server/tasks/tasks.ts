import type { Assets } from '../assets/assets.ts';
import type { GatewayId } from '../assets/contact.ts';
import { readRoutes, type Context, type Route } from '../http/routing.ts';
import type { IssueId } from '../ids.ts';
import { validate } from '@atlas/protocol';
import { isWaiting, readProgress, transitionTask, type Task } from './task-lifecycle.ts';

// `wanted` is the wanted order: every waiting Task, sent whole to the gateway. `reported` is the
// order the Asset holds, kept exactly as its gateway last reported it (ADR-0006, ADR-0019).
interface Queue {
  wanted: string[];
  reported: string[];
}
function listing(entry: Task) {
  const { cancelRequested, ...task } = entry;
  return { task, requests: { cancelRequested } };
}
function isOrder(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(id => typeof id === 'string');
}
function same(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}
type Reply = Context['reply'];

export class Tasks {
  private queues = new Map<string, Queue>();
  private tasks = new Map<string, Task>();
  private append: (...events: object[]) => void;

  private readonly assets: Assets;
  private readonly issueId: IssueId;

  constructor(append: (...events: object[]) => void, assets: Assets, issueId: IssueId) {
    this.assets = assets;
    this.append = append;
    this.issueId = issueId;
  }

  private queueOf(assetId: string): Queue {
    return this.queues.get(assetId) ?? { wanted: [], reported: [] };
  }

  // Logs every change first, so a failed write leaves Core's state untouched. A reported order is
  // logged even when unchanged, so the log keeps every report the gateway sent.
  private commit(assetId: string, tasks: Task[], orders: Partial<Queue> = {}) {
    const queue = this.queueOf(assetId);
    const next = { ...queue, ...orders };
    const events: object[] = [];
    for (const task of tasks) {
      const current = listing(task);
      const reasons = validate('task', current.task);
      if (reasons.length) throw new Error(reasons.join(', '));
      const previous = this.tasks.get(task.taskId);
      if (previous?.state !== task.state) events.push({ type: 'task', ...current.task });
      if (previous && previous.cancelRequested !== task.cancelRequested) {
        events.push({ type: 'taskRequests', taskId: task.taskId, requests: current.requests });
      }
    }
    if (!same(next.wanted, queue.wanted)) events.push({ type: 'wantedOrder', assetId, queue: next.wanted });
    if (orders.reported) events.push({ type: 'taskQueue', assetId, queue: orders.reported });
    if (events.length) this.append(...events);
    for (const task of tasks) this.tasks.set(task.taskId, task);
    this.queues.set(assetId, next);
  }

  private isWaiting(id: string) {
    const task = this.tasks.get(id);
    return task !== undefined && isWaiting(task);
  }

  // Reads a Task queue record, `{ queue }` or the whole `{ assetId, queue }`, naming only this Asset's Tasks.
  private readOrder(assetId: string, body: unknown, reply: Reply): string[] | undefined {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return void reply(400, {});
    const record = { assetId, ...body };
    const reasons = validate('taskQueue', record);
    if (reasons.length || record.assetId !== assetId || !('queue' in record) || !isOrder(record.queue)) {
      return void reply(400, { reasons });
    }
    if (!record.queue.every(id => this.tasks.get(id)?.assetId === assetId)) {
      return void reply(400, { error: 'Unknown Task for this Asset' });
    }
    return record.queue;
  }

  private taskView(task: Task) {
    const row = listing(task);
    return this.assets.inContact(task.assetId) === false ? { ...row, stale: true } : row;
  }

  list(assetId?: string) {
    const tasks = [...this.tasks.values()];
    return (assetId === undefined ? tasks : tasks.filter(task => task.assetId === assetId))
      .map(task => this.taskView(task));
  }

  private get(id: string) {
    const task = this.tasks.get(id);
    return task && this.taskView(task);
  }

  private gatewayState(assetId: string, gatewayId: GatewayId, reply: Reply) {
    const owner = this.assets.gatewayFor(assetId);
    if (!owner) return reply(404, {});
    if (owner !== gatewayId) return reply(403, { error: 'Asset belongs to another gateway' });
    const tasks = this.list(assetId).map(({ task, requests }) => ({ task, requests }));
    const settings = this.assets.requestedSettingsFor(assetId);
    reply(200, { wantedOrder: this.queueOf(assetId).wanted, tasks, settings });
  }

  private listForAsset(assetId: string, reply: Reply) {
    if (!this.assets.has(assetId)) return reply(404, {});
    reply(200, this.list(assetId));
  }

  // The view leaves out Tasks that started or finished since the Asset's last report.
  private queueView(assetId: string) {
    const { wanted, reported } = this.queueOf(assetId);
    const queue = reported.filter(id => this.isWaiting(id));
    return { queue, wanted, awaitingAsset: !same(wanted, queue), stale: this.assets.inContact(assetId) === false };
  }

  private queue(assetId: string, reply: Reply) {
    if (!this.assets.has(assetId)) return reply(404, {});
    reply(200, this.queueView(assetId));
  }

  private queueRecord(assetId: string) {
    return { assetId, ...this.queueView(assetId) };
  }

  private getQueue(assetId: string) {
    if (this.assets.has(assetId)) return this.queueRecord(assetId);
  }

  listQueues() {
    return Array.from(this.assets.ids(), assetId => this.queueRecord(assetId));
  }

  // Last write wins: Tasks that started or finished meanwhile drop out, and Tasks the Operator
  // left out keep their order at the end.
  private setWantedOrder(assetId: string, body: unknown, reply: Reply) {
    if (!this.assets.has(assetId)) return reply(404, {});
    const order = this.readOrder(assetId, body, reply);
    if (!order) return;
    const placed = order.filter(id => this.isWaiting(id));
    const placedIds = new Set(placed);
    const rest = this.queueOf(assetId).wanted.filter(id => !placedIds.has(id));
    this.commit(assetId, [], { wanted: [...placed, ...rest] });
    this.queue(assetId, reply);
  }

  private reportQueue(assetId: string, gatewayId: GatewayId, body: unknown, reply: Reply) {
    const owner = this.assets.gatewayFor(assetId);
    if (!owner) return reply(404, {});
    if (owner !== gatewayId) return reply(403, {});
    const reported = this.readOrder(assetId, body, reply);
    if (!reported) return;
    const queued = reported.flatMap((id): Task[] => {
      const task = this.tasks.get(id);
      const next = task && transitionTask(task, { kind: 'queueReported' });
      return next && next !== task ? [next] : [];
    });
    this.commit(assetId, queued, { reported });
    this.queue(assetId, reply);
  }

  private create(body: unknown, reply: Reply) {
    if (!body || typeof body !== 'object' || !('assetId' in body) || typeof body.assetId !== 'string' ||
        !('command' in body) || Object.keys(body).length !== 2) return reply(400, { error: 'Expected only assetId and command' });
    const command = body.command;
    const reasons = validate('command', command);
    if (reasons.length || !command || typeof command !== 'object' || !('name' in command) ||
        typeof command.name !== 'string') return reply(400, { reasons });
    const supported = this.assets.supportsCommand(body.assetId, command.name);
    if (supported === undefined) return reply(404, {});
    if (!supported) return reply(400, { error: 'Asset does not support this Command' });
    if (!this.assets.isAvailable(body.assetId, command.name)) {
      return reply(400, { error: 'Command is currently unavailable for this Asset' });
    }
    const task: Task = { taskId: this.issueId('T'), assetId: body.assetId, command, state: 'pending' };
    this.commit(task.assetId, [task], { wanted: [...this.queueOf(task.assetId).wanted, task.taskId] });
    reply(201, listing(task).task);
  }

  private cancel(id: string, body: unknown, reply: Reply) {
    const task = this.tasks.get(id);
    if (!task) return reply(404, {});
    if (!body || typeof body !== 'object' || Array.isArray(body) || 'taskId' in body ||
        validate('cancel', { taskId: id, ...body }).length) return reply(400, {});
    const next = transitionTask(task, { kind: 'cancelRequested' });
    if (!next) return reply(409, { error: 'Task is already finished' });
    if (next !== task) this.commit(task.assetId, [next]);
    reply(202, {});
  }

  private report(id: string, gatewayId: GatewayId, body: unknown, reply: Reply) {
    const task = this.tasks.get(id);
    if (!task) return reply(404, {});
    if (this.assets.gatewayFor(task.assetId) !== gatewayId) return reply(403, {});
    const progress = readProgress(id, body);
    if (!progress) return reply(400, {});
    const next = transitionTask(task, { kind: 'progressReported', progress });
    if (!next) return reply(409, { error: 'Invalid Task transition' });
    if (next !== task) {
      this.commit(task.assetId, [next], { wanted: this.queueOf(task.assetId).wanted.filter(item => item !== id) });
    }
    reply(200, listing(next).task);
  }

  readonly routes: Route[] = [
    ...readRoutes('/task-queues', () => this.assets.ids(), id => this.getQueue(id)),
    ...readRoutes('/tasks', () => this.tasks.keys(), id => this.get(id)),
    { method: 'GET', path: /^\/assets\/([^/]+)\/queue$/,
      handle: ({ reply }, [, asset]) => this.queue(asset, reply) },
    { method: 'PUT', path: /^\/assets\/([^/]+)\/queue$/,
      handle: ({ withJson, reply }, [, asset]) => withJson(body => this.setWantedOrder(asset, body, reply)) },
    { gatewayWrite: 'queued', method: 'POST', path: /^\/assets\/([^/]+)\/queue\/reports$/,
      handle: ({ withJson, reply, requireGateway }, [, asset]) => {
        const gatewayId = requireGateway();
        return withJson(body => this.reportQueue(asset, gatewayId, body, reply));
      } },
    { method: 'GET', path: /^\/assets\/([^/]+)\/state$/,
      handle: ({ requireGateway, reply }, [, asset]) => this.gatewayState(asset, requireGateway(), reply) },
    { method: 'GET', path: /^\/assets\/([^/]+)\/tasks$/,
      handle: ({ reply }, [, asset]) => this.listForAsset(asset, reply) },
    { method: 'POST', path: /^\/tasks$/,
      handle: ({ reply, withJson }) => withJson(body => this.create(body, reply)) },
    { method: 'POST', path: /^\/tasks\/([^/]+)\/cancel$/,
      handle: ({ req, withJson, reply }, [, id]) => req.headers['transfer-encoding'] || Number(req.headers['content-length'])
        ? withJson(body => this.cancel(id, body, reply)) : this.cancel(id, {}, reply) },
    { gatewayWrite: 'queued', method: 'POST', path: /^\/tasks\/([^/]+)\/reports$/,
      handle: ({ requireGateway, reply, withJson }, [, id]) => {
        const gatewayId = requireGateway();
        return withJson(body => this.report(id, gatewayId, body, reply));
      } }
  ];
}
