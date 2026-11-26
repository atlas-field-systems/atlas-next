import type { AssetPicture } from './reports.ts';
import type { Route } from './routing.ts';
import { randomUUID } from 'node:crypto';
import { validate } from '@atlas/protocol';

type State = 'pending' | 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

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
// order the Asset holds, as its gateway reports it (ADR-0006, ADR-0019).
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
// Reads `{ queue }`, a whole Task queue order for this Asset.
function readQueue(assetId: string, body: unknown): { queue: string[] } | { reasons: string[] } {
  if (!body || typeof body !== 'object' || !('queue' in body) || Object.keys(body).length !== 1) {
    return { reasons: ['Expected only queue'] };
  }
  const { queue } = body;
  const reasons = validate('taskQueue', { assetId, queue });
  return reasons.length || !isOrder(queue) ? { reasons } : { queue };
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

  constructor(append: (...events: object[]) => void, picture: AssetPicture) {
    this.picture = picture;
    this.append = append;
  }

  private queueOf(assetId: string): Queue {
    return this.queues.get(assetId) ?? { wanted: [], reported: [] };
  }

  // Logs every change first, so a failed write leaves Core's state untouched.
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
    if (!same(next.reported, queue.reported)) events.push({ type: 'taskQueue', assetId, queue: next.reported });
    if (events.length) this.append(...events);
    for (const task of tasks) this.tasks.set(task.taskId, task);
    this.queues.set(assetId, next);
  }

  private isWaiting(id: string) {
    const state = this.tasks.get(id)?.state;
    return state !== undefined && waiting(state);
  }

  private belongs(assetId: string, ids: readonly string[]) {
    return ids.every(id => this.tasks.get(id)?.assetId === assetId);
  }

  list(assetId: string, reply: Reply) {
    if (!this.picture.get(assetId)) return reply(404, {});
    const tasks = [...this.tasks.values()].filter(task => task.assetId === assetId);
    reply(200, this.picture.inContact(assetId) === false ? tasks.map(task => ({ ...listing(task), stale: true })) : tasks.map(listing));
  }

  queue(assetId: string, reply: Reply) {
    if (!this.picture.get(assetId)) return reply(404, {});
    const { wanted, reported } = this.queueOf(assetId);
    reply(200, { queue: reported, wanted, awaitingAsset: !same(wanted, reported), stale: this.picture.inContact(assetId) === false });
  }

  // An Operator sets the whole wanted order. Last write wins: Tasks that started or finished
  // meanwhile drop out, and Tasks the Operator left out keep their order at the end.
  order(assetId: string, body: unknown, reply: Reply) {
    if (!this.picture.get(assetId)) return reply(404, {});
    const read = readQueue(assetId, body);
    if ('reasons' in read) return reply(400, read);
    if (!this.belongs(assetId, read.queue)) return reply(400, { error: 'Unknown Task for this Asset' });
    const placed = read.queue.filter(id => this.isWaiting(id));
    const rest = this.queueOf(assetId).wanted.filter(id => !placed.includes(id));
    this.commit(assetId, [], { wanted: [...placed, ...rest] });
    this.queue(assetId, reply);
  }

  // A pending Task becomes queued once the Asset reports holding it. A Task the Asset later
  // leaves out stays queued and shows only as a difference: Task state never moves backward.
  reportQueue(assetId: string, gateway: string, body: unknown, reply: Reply) {
    if (!this.picture.get(assetId)) return reply(404, {});
    if (this.picture.gatewayFor(assetId) !== gateway) return reply(403, {});
    const read = readQueue(assetId, body);
    if ('reasons' in read) return reply(400, read);
    if (!this.belongs(assetId, read.queue)) return reply(400, { error: 'Unknown Task for this Asset' });
    // A Task that started or finished while this report was in flight is no longer waiting.
    const reported = read.queue.filter(id => this.isWaiting(id));
    const queued = [...this.tasks.values()].flatMap((task): Task[] =>
      task.state === 'pending' && reported.includes(task.taskId) ? [{ ...task, state: 'queued' }] : []);
    this.commit(assetId, queued, { reported });
    this.queue(assetId, reply);
  }

  create(body: unknown, reply: Reply) {
    if (!body || typeof body !== 'object' || !('assetId' in body) || typeof body.assetId !== 'string' ||
        !('command' in body)) return reply(400, { error: 'Expected assetId and command' });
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

  report(id: string, gateway: string, body: unknown, reply: Reply) {
    const task = this.tasks.get(id);
    if (!task) return reply(404, {});
    if (this.picture.gatewayFor(task.assetId) !== gateway) return reply(403, {});
    if (!body || typeof body !== 'object' || 'taskId' in body ||
        validate('taskStateReport', { taskId: id, ...body }).length || !('state' in body)) return reply(400, {});
    const { state } = body;
    if (state !== 'running' && state !== 'done' && state !== 'failed' && state !== 'cancelled') return reply(400, {});
    if (state === task.state) return reply(200, listing(task).task);
    if (finished(task.state)) return reply(409, { error: 'Invalid Task transition' });
    const reason = 'reason' in body && typeof body.reason === 'string' ? { reason: body.reason } : {};
    const { cancelRequested, reason: previousReason, ...rest } = task;
    const next: Task = { ...rest, state, ...(!finished(state) && cancelRequested && { cancelRequested }), ...reason };
    const { wanted, reported } = this.queueOf(task.assetId);
    this.commit(task.assetId, [next], { wanted: wanted.filter(item => item !== id), reported: reported.filter(item => item !== id) });
    reply(200, listing(next).task);
  }
}

export function taskRoutes(tasks: Tasks): Route[] {
  return [
    { method: 'GET', path: /^\/assets\/([^/]+)\/queue$/,
      handle: ({ reply }, [, asset]) => tasks.queue(asset, reply) },
    { method: 'PUT', path: /^\/assets\/([^/]+)\/queue$/,
      handle: ({ withJson, reply }, [, asset]) => withJson(body => tasks.order(asset, body, reply)) },
    { method: 'POST', path: /^\/assets\/([^/]+)\/queue\/reports$/,
      handle: ({ withJson, reply, apiKey }, [, asset]) => withJson(body => tasks.reportQueue(asset, apiKey, body, reply)) },
    { method: 'GET', path: /^\/assets\/([^/]+)\/tasks$/,
      handle: ({ reply }, [, asset]) => tasks.list(asset, reply) },
    { method: 'POST', path: /^\/tasks$/,
      handle: ({ reply, withJson }) => withJson(body => tasks.create(body, reply)) },
    { method: 'POST', path: /^\/tasks\/([^/]+)\/cancel$/,
      handle: ({ req, withJson, reply }, [, id]) => req.headers['transfer-encoding'] || Number(req.headers['content-length'])
        ? withJson(body => tasks.cancel(id, body, reply)) : tasks.cancel(id, {}, reply) },
    { method: 'POST', path: /^\/tasks\/([^/]+)\/reports$/,
      handle: ({ apiKey, reply, withJson }, [, id]) => withJson(body => tasks.report(id, apiKey, body, reply)) }
  ];
}
