import type { AssetPicture } from '../assets/reports.ts';
import type { GatewayId } from '../assets/contact.ts';
import type { Route } from '../http/routing.ts';
import { randomUUID } from 'node:crypto';
import { validate } from '@atlas/protocol';

const states = ['pending', 'queued', 'running', 'done', 'failed', 'cancelled'] as const;
type State = typeof states[number];

function isState(value: unknown): value is State {
  return states.some(state => state === value);
}
function finished(state: State) {
  return state === 'done' || state === 'failed' || state === 'cancelled';
}
function waiting(state: State) {
  return state === 'pending' || state === 'queued';
}
interface Task {
  taskId: string;
  assetId: string;
  command: object;
  state: State;
  reason?: string;
  cancelRequested?: true;
}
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
type Reply = (status: number, body: unknown) => void;

export class Tasks {
  private queues = new Map<string, Queue>();
  private tasks = new Map<string, Task>();
  private append: (...events: object[]) => void;

  private readonly picture: AssetPicture;

  private readonly stateChanged: (assetId: string) => void;

  constructor(append: (...events: object[]) => void, picture: AssetPicture, stateChanged: (assetId: string) => void) {
    this.stateChanged = stateChanged;
    this.picture = picture;
    this.append = append;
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
    const stateChanged = events.length > 0;
    if (orders.reported) events.push({ type: 'taskQueue', assetId, queue: orders.reported });
    if (events.length) this.append(...events);
    for (const task of tasks) this.tasks.set(task.taskId, task);
    this.queues.set(assetId, next);
    if (stateChanged) this.stateChanged(assetId);
  }

  private isWaiting(id: string) {
    const state = this.tasks.get(id)?.state;
    return state !== undefined && waiting(state);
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
    return this.picture.inContact(task.assetId) === false ? { ...row, stale: true } : row;
  }

  ids() {
    return this.tasks.keys();
  }

  list(assetId?: string) {
    const tasks = [...this.tasks.values()];
    return (assetId === undefined ? tasks : tasks.filter(task => task.assetId === assetId))
      .map(task => this.taskView(task));
  }

  get(id: string) {
    const task = this.tasks.get(id);
    return task && this.taskView(task);
  }

  gatewayState(assetId: string, gatewayId: GatewayId, reply: Reply) {
    const owner = this.picture.gatewayFor(assetId);
    if (!owner) return reply(404, {});
    if (owner !== gatewayId) return reply(403, { error: 'Asset belongs to another gateway' });
    reply(200, this.fullState(assetId));
  }

  fullState(assetId: string) {
    const tasks = this.list(assetId).map(({ task, requests }) => ({ task, requests }));
    const pause = this.picture.requestedPause.get(assetId);
    return { wantedOrder: this.queueOf(assetId).wanted, tasks,
      settings: pause === undefined ? [] : [{ name: 'pause', value: pause }] };
  }

  listForAsset(assetId: string, reply: Reply) {
    if (!this.picture.get(assetId)) return reply(404, {});
    reply(200, this.list(assetId));
  }

  // The view leaves out Tasks that started or finished since the Asset's last report.
  private queueView(assetId: string) {
    const { wanted, reported } = this.queueOf(assetId);
    const queue = reported.filter(id => this.isWaiting(id));
    return { queue, wanted, awaitingAsset: !same(wanted, queue), stale: this.picture.inContact(assetId) === false };
  }

  queue(assetId: string, reply: Reply) {
    if (!this.picture.get(assetId)) return reply(404, {});
    reply(200, this.queueView(assetId));
  }

  private queueRecord(assetId: string) {
    return { assetId, ...this.queueView(assetId) };
  }

  getQueue(assetId: string) {
    if (this.picture.get(assetId)) return this.queueRecord(assetId);
  }

  listQueues() {
    return Array.from(this.picture.assetIds(), assetId => this.queueRecord(assetId));
  }

  // Last write wins: Tasks that started or finished meanwhile drop out, and Tasks the Operator
  // left out keep their order at the end.
  setWantedOrder(assetId: string, body: unknown, reply: Reply) {
    if (!this.picture.get(assetId)) return reply(404, {});
    const order = this.readOrder(assetId, body, reply);
    if (!order) return;
    const placed = order.filter(id => this.isWaiting(id));
    const placedIds = new Set(placed);
    const rest = this.queueOf(assetId).wanted.filter(id => !placedIds.has(id));
    this.commit(assetId, [], { wanted: [...placed, ...rest] });
    this.queue(assetId, reply);
  }

  // A pending Task becomes queued once the Asset reports holding it. A Task the Asset later
  // leaves out stays queued and shows only as a difference: Task state never moves backward.
  reportQueue(assetId: string, gatewayId: GatewayId, body: unknown, reply: Reply) {
    if (!this.picture.get(assetId)) return reply(404, {});
    if (this.picture.gatewayFor(assetId) !== gatewayId) return reply(403, {});
    const reported = this.readOrder(assetId, body, reply);
    if (!reported) return;
    const queued = reported.flatMap((id): Task[] => {
      const task = this.tasks.get(id);
      return task?.state === 'pending' ? [{ ...task, state: 'queued' }] : [];
    });
    this.commit(assetId, queued, { reported });
    this.queue(assetId, reply);
  }

  create(body: unknown, reply: Reply) {
    if (!body || typeof body !== 'object' || !('assetId' in body) || typeof body.assetId !== 'string' ||
        !('command' in body) || Object.keys(body).length !== 2) return reply(400, { error: 'Expected only assetId and command' });
    const command = body.command;
    const reasons = validate('command', command);
    if (reasons.length || !command || typeof command !== 'object' || !('name' in command) ||
        typeof command.name !== 'string') return reply(400, { reasons });
    const asset = this.picture.get(body.assetId);
    if (!asset) return reply(404, {});
    if (!asset.description.commands.includes(command.name)) return reply(400, { error: 'Asset does not support this Command' });
    const task: Task = { taskId: randomUUID(), assetId: body.assetId, command, state: 'pending' };
    this.commit(task.assetId, [task], { wanted: [...this.queueOf(task.assetId).wanted, task.taskId] });
    reply(201, listing(task).task);
  }

  cancel(id: string, body: unknown, reply: Reply) {
    const task = this.tasks.get(id);
    if (!task) return reply(404, {});
    if (!body || typeof body !== 'object' || Array.isArray(body) || 'taskId' in body ||
        validate('cancel', { taskId: id, ...body }).length) return reply(400, {});
    if (finished(task.state)) return reply(409, { error: 'Task is already finished' });
    this.commit(task.assetId, [{ ...task, cancelRequested: true }]);
    reply(202, {});
  }

  report(id: string, gatewayId: GatewayId, body: unknown, reply: Reply) {
    const task = this.tasks.get(id);
    if (!task) return reply(404, {});
    if (this.picture.gatewayFor(task.assetId) !== gatewayId) return reply(403, {});
    if (!body || typeof body !== 'object' || 'taskId' in body ||
        validate('taskStateReport', { taskId: id, ...body }).length || !('state' in body) || !isState(body.state)) return reply(400, {});
    const { state } = body;
    if (state === task.state) return reply(200, listing(task).task);
    if (finished(task.state)) return reply(409, { error: 'Invalid Task transition' });
    const reason = 'reason' in body && typeof body.reason === 'string' ? { reason: body.reason } : {};
    const { cancelRequested, reason: previousReason, ...rest } = task;
    const next: Task = { ...rest, state, ...(!finished(state) && cancelRequested && { cancelRequested }), ...reason };
    this.commit(task.assetId, [next], { wanted: this.queueOf(task.assetId).wanted.filter(item => item !== id) });
    reply(200, listing(next).task);
  }
}

export function taskRoutes(tasks: Tasks): Route[] {
  return [
    { method: 'GET', path: /^\/assets\/([^/]+)\/queue$/,
      handle: ({ reply }, [, asset]) => tasks.queue(asset, reply) },
    { method: 'PUT', path: /^\/assets\/([^/]+)\/queue$/,
      handle: ({ withJson, reply }, [, asset]) => withJson(body => tasks.setWantedOrder(asset, body, reply)) },
    { gatewayWrite: 'queued', method: 'POST', path: /^\/assets\/([^/]+)\/queue\/reports$/,
      handle: ({ withJson, reply, requireGateway }, [, asset]) => {
        const gatewayId = requireGateway();
        return withJson(body => tasks.reportQueue(asset, gatewayId, body, reply));
      } },
    { method: 'GET', path: /^\/assets\/([^/]+)\/state$/,
      handle: ({ requireGateway, reply }, [, asset]) => tasks.gatewayState(asset, requireGateway(), reply) },
    { method: 'GET', path: /^\/assets\/([^/]+)\/tasks$/,
      handle: ({ reply }, [, asset]) => tasks.listForAsset(asset, reply) },
    { method: 'POST', path: /^\/tasks$/,
      handle: ({ reply, withJson }) => withJson(body => tasks.create(body, reply)) },
    { method: 'POST', path: /^\/tasks\/([^/]+)\/cancel$/,
      handle: ({ req, withJson, reply }, [, id]) => req.headers['transfer-encoding'] || Number(req.headers['content-length'])
        ? withJson(body => tasks.cancel(id, body, reply)) : tasks.cancel(id, {}, reply) },
    { gatewayWrite: 'queued', method: 'POST', path: /^\/tasks\/([^/]+)\/reports$/,
      handle: ({ requireGateway, reply, withJson }, [, id]) => {
        const gatewayId = requireGateway();
        return withJson(body => tasks.report(id, gatewayId, body, reply));
      } }
  ];
}
