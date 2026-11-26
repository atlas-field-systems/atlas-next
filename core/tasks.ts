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
// Both orders hold the Asset's waiting Tasks. Core sends `wanted` to the gateway whole; the
// gateway reports `reported`, the order the Asset holds (ADR-0006, ADR-0019).
interface Queue {
  wanted: string[];
  reported: string[];
}
function listing(entry: Task) {
  const { cancelRequested, ...task } = entry;
  return { task, requests: { cancelRequested } };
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
    if (!same(next.wanted, queue.wanted)) events.push({ type: 'wantedTaskQueue', assetId, queue: next.wanted });
    if (!same(next.reported, queue.reported)) events.push({ type: 'taskQueue', assetId, queue: next.reported });
    if (events.length) this.append(...events);
    for (const task of tasks) this.tasks.set(task.taskId, task);
    this.queues.set(assetId, next);
  }

  private waitingIds(assetId: string) {
    return new Set([...this.tasks.values()]
      .filter(task => task.assetId === assetId && waiting(task.state)).map(task => task.taskId));
  }

  list(assetId: string, reply: Reply) {
    if (!this.picture.get(assetId)) return reply(404, {});
    const tasks = [...this.tasks.values()].filter(task => task.assetId === assetId);
    reply(200, this.picture.inContact(assetId) === false ? tasks.map(task => ({ ...listing(task), stale: true })) : tasks.map(listing));
  }

  queue(assetId: string, reply: Reply) {
    if (!this.picture.get(assetId)) return reply(404, {});
    const { wanted, reported } = this.queueOf(assetId);
    reply(200, { queue: reported, wanted, pending: !same(wanted, reported), stale: this.picture.inContact(assetId) === false });
  }

  // An Operator sets the whole order they want; the Asset's order changes only when it reports.
  order(assetId: string, body: unknown, reply: Reply) {
    if (!this.picture.get(assetId)) return reply(404, {});
    if (!body || typeof body !== 'object' || !('queue' in body) || Object.keys(body).length !== 1) return reply(400, {});
    const { queue } = body;
    const reasons = validate('taskQueue', { assetId, queue });
    if (reasons.length || !Array.isArray(queue)) return reply(400, { reasons });
    const expected = this.waitingIds(assetId);
    if (queue.length !== expected.size || !queue.every(id => expected.has(id))) {
      return reply(409, { error: 'The order must hold exactly the Asset\'s waiting Tasks' });
    }
    this.commit(assetId, [], { wanted: queue });
    this.queue(assetId, reply);
  }

  // A Task is queued exactly while the Asset's reported order holds it.
  reportQueue(assetId: string, gateway: string, body: unknown, reply: Reply) {
    if (!this.picture.get(assetId)) return reply(404, {});
    if (this.picture.gatewayFor(assetId) !== gateway) return reply(403, {});
    if (!body || typeof body !== 'object' || !('queue' in body) || Object.keys(body).length !== 1) return reply(400, {});
    const { queue } = body;
    const reasons = validate('taskQueue', { assetId, queue });
    if (reasons.length || !Array.isArray(queue)) return reply(400, { reasons });
    const tasks = queue.map(id => this.tasks.get(id));
    if (tasks.some(task => task?.assetId !== assetId)) return reply(400, { error: 'Unknown Task for this Asset' });
    // A Task that finished or started while this report was in flight is no longer waiting.
    const reported = queue.filter(id => waiting(this.tasks.get(id)?.state ?? 'done'));
    const changed = [...this.tasks.values()].flatMap((task): Task[] => {
      if (task.assetId !== assetId || !waiting(task.state)) return [];
      const state: State = reported.includes(task.taskId) ? 'queued' : 'pending';
      return state === task.state ? [] : [{ ...task, state }];
    });
    this.commit(assetId, changed, { reported });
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
