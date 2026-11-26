import type { AssetPicture } from './reports.ts';
import type { Route } from './routing.ts';
import { randomUUID } from 'node:crypto';
import { validate } from '@atlas/protocol';

import { placed, readPlacement, type Placement } from './task-queue.ts';

type State = 'pending' | 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

function finished(state: State) {
  return state === 'done' || state === 'failed' || state === 'cancelled';
}
interface Task {
  taskId: string;
  assetId: string;
  command: object;
  state: State;
  reason?: string;
  cancelRequested?: true;
  pendingPlacement?: Placement;
  requestId?: string;
}
function listing(entry: Task) {
  const { requestId, pendingPlacement, cancelRequested, ...task } = entry;
  return { task, requests: { requestId, pendingPlacement, cancelRequested } };
}
type Reply = (status: number, body: unknown) => void;

export class Tasks {
  private queues = new Map<string, string[]>();
  private tasks = new Map<string, Task>();
  private append: (...events: object[]) => void;

  private readonly picture: AssetPicture;

  constructor(append: (...events: object[]) => void, picture: AssetPicture) {
    this.picture = picture;
    this.append = append;
  }

  private record(task: Task, queue?: string[]) {
    const current = listing(task);
    const previous = this.tasks.get(task.taskId);
    const reasons = validate('task', current.task);
    if (reasons.length) throw new Error(reasons.join(', '));
    const events: object[] = [];
    if (!previous || previous.state !== task.state) events.push({ type: 'task', ...current.task });
    const updated = [task];
    const recordRequests = (entry: Task) => events.push({ type: 'taskRequests', taskId: entry.taskId, requests: listing(entry).requests });
    if (previous?.requestId !== task.requestId || previous?.pendingPlacement !== task.pendingPlacement ||
        previous?.cancelRequested !== task.cancelRequested) recordRequests(task);
    const oldOrder = this.queues.get(task.assetId) ?? [];
    if (queue && (oldOrder.length !== queue.length || oldOrder.some((id, i) => id !== queue[i]))) {
      events.push({ type: 'taskQueue', assetId: task.assetId, queue });
      for (const queued of this.tasks.values()) {
        if (queued.assetId !== task.assetId || (queued.taskId === task.taskId && queued !== task) ||
            (!queued.pendingPlacement && !queued.requestId)) continue;
        if ((!queued.requestId || queue.includes(queued.taskId)) && placed(queue, queued.taskId, queued.pendingPlacement)) continue;
        const { requestId, pendingPlacement, ...cleared } = queued;
        updated.push(cleared);
        recordRequests(cleared);
      }
    }
    if (events.length) this.append(...events);
    if (queue) this.queues.set(task.assetId, queue);
    for (const entry of updated) this.tasks.set(entry.taskId, entry);
    return current.task;
  }

  list(assetId: string, reply: Reply) {
    if (!this.picture.get(assetId)) return reply(404, {});
    const tasks = [...this.tasks.values()].filter(task => task.assetId === assetId);
    reply(200, this.picture.inContact(assetId) === false ? tasks.map(task => ({ ...listing(task), stale: true })) : tasks.map(listing));
  }

  queue(assetId: string, reply: Reply) {
    if (!this.picture.get(assetId)) return reply(404, {});
    reply(200, { queue: this.queues.get(assetId) ?? [], stale: this.picture.inContact(assetId) === false });
  }

  move(id: string, body: unknown, reply: Reply) {
    const task = this.tasks.get(id);
    if (!task) return reply(404, {});
    const placement = readPlacement(body);
    if (!body || typeof body !== 'object' || Array.isArray(body) || 'taskId' in body ||
        validate('queueChangeRequest', { ...body, taskId: id }).length) return reply(400, {});
    if (task.state !== 'queued' || !this.queues.get(task.assetId)?.includes(id) ||
        !placed(this.queues.get(task.assetId) ?? [], id, placement)) return reply(409, {});
    const requestId = randomUUID();
    this.record({ ...task, pendingPlacement: placement, requestId });
    reply(202, { requestId });
  }

  private confirmedOrder(assetId: string, queue: unknown): queue is string[] {
    const expected = new Set(this.queues.get(assetId));
    return !validate('queueConfirmation', { assetId, queue }).length &&
      Array.isArray(queue) && queue.length === expected.size && queue.every(id => expected.has(id));
  }

  confirmMove(id: string, gateway: string, body: unknown, reply: Reply) {
    const task = this.tasks.get(id);
    if (!task) return reply(404, {});
    if (this.picture.gatewayFor(task.assetId) !== gateway) return reply(403, {});
    if (!body || typeof body !== 'object' || !('requestId' in body)) return reply(400, {});
    if (!task.requestId || task.requestId !== body.requestId) return reply(409, {});
    if (!('queue' in body) || !this.confirmedOrder(task.assetId, body.queue) ||
        Object.keys(body).some(key => key !== 'requestId' && key !== 'queue')) return reply(400, {});
    const order = body.queue;
    const { requestId, pendingPlacement, ...confirmed } = task;
    const result = this.record(confirmed, order);
    reply(200, result);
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
    const placement = 'placement' in body ? readPlacement(body.placement) : undefined;
    const taskId = randomUUID();
    if (('placement' in body && !placement) ||
        validate('queueChangeRequest', { taskId, ...placement }).length) return reply(400, {});
    if (placement && !placed(this.queues.get(body.assetId) ?? [], '', placement)) return reply(409, {});
    reply(201, this.record({ taskId, assetId: body.assetId, command, state: 'pending', ...(placement && { pendingPlacement: placement }) }));
  }

  cancel(id: string, body: unknown, reply: Reply) {
    const task = this.tasks.get(id);
    if (!task) return reply(404, {});
    if (!body || typeof body !== 'object' || Array.isArray(body) || 'taskId' in body ||
        validate('cancel', { taskId: id, ...body }).length) return reply(400, {});
    if (finished(task.state)) return reply(409, { error: 'Task is already finished' });
    this.append({ type: 'taskCancelRequested', taskId: id, assetId: task.assetId });
    task.cancelRequested = true;
    reply(202, {});
  }

  report(id: string, gateway: string, body: unknown, reply: Reply) {
    const task = this.tasks.get(id);
    if (!task) return reply(404, {});
    if (this.picture.gatewayFor(task.assetId) !== gateway) return reply(403, {});
    if (!body || typeof body !== 'object' || !('state' in body)) return reply(400, {});
    const envelope: { state: unknown; queue?: unknown } = body;
    const { queue, ...report } = envelope;
    if ('taskId' in report || validate('taskStateReport', { taskId: id, ...report }).length) return reply(400, {});
    const { state } = body;
    if (state !== 'queued' && state !== 'running' && state !== 'done' && state !== 'failed' && state !== 'cancelled') return reply(400, {});
    const reason = 'reason' in body ? body.reason : undefined;
    if (queue !== undefined && state !== 'queued') return reply(400, {});
    if (state === task.state && state !== 'queued') return reply(200, listing(task).task);
    if (finished(task.state) || (state === 'queued' && task.state !== 'pending' && task.state !== 'queued')) {
      return reply(409, { error: 'Invalid Task transition' });
    }
    let appliedOrder: string[] | undefined;
    if (state === 'queued') {
      if (!Array.isArray(queue) || validate('queueConfirmation', { assetId: task.assetId, queue }).length ||
          !queue.includes(id) || !queue.every(item => {
            const member = this.tasks.get(item);
            return member?.assetId === task.assetId && !finished(member.state);
          })) return reply(400, {});
      if (state === task.state) return reply(200, this.record(task, queue));
      appliedOrder = queue;
    }
    const previous = this.queues.get(task.assetId) ?? [];
    const order = appliedOrder ?? (previous.includes(id) ? previous.filter(item => item !== id) : undefined);
    const { pendingPlacement, requestId, cancelRequested, reason: previousReason, ...confirmed } = task;
    const result = this.record({ ...confirmed, ...(!finished(state) && cancelRequested && { cancelRequested }), state, ...(typeof reason === 'string' ? { reason } : {}) }, order);
    reply(200, result);
  }
}

export function taskRoutes(tasks: Tasks): Route[] {
  return [
    { method: 'GET', path: /^\/assets\/([^/]+)\/queue$/,
      handle: ({ reply }, [, asset]) => tasks.queue(asset, reply) },
    { method: 'POST', path: /^\/tasks\/([^/]+)\/placement$/,
      handle: ({ withJson, reply }, [, id]) => withJson(body => tasks.move(id, body, reply)) },
    { method: 'POST', path: /^\/tasks\/([^/]+)\/placement\/confirm$/,
      handle: ({ withJson, reply, apiKey }, [, id]) => withJson(body => tasks.confirmMove(id, apiKey, body, reply)) },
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
