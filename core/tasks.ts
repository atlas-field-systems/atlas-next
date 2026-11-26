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
  pendingPlacement?: Placement;
  requestId?: string;
}
type Reply = (status: number, body: unknown) => void;

export class Tasks {
  private queues = new Map<string, string[]>();
  private tasks = new Map<string, Task>();
  private append: (event: object) => void;

  private readonly picture: AssetPicture;

  constructor(append: (event: object) => void, picture: AssetPicture) {
    this.picture = picture;
    this.append = append;
  }

  private record(task: Task, queue?: string[]) {
    this.append({ type: 'task', ...task, ...(queue && { queue }) });
    if (queue) this.queues.set(task.assetId, queue);
    this.tasks.set(task.taskId, task);
    return task;
  }

  list(assetId: string, reply: Reply) {
    if (!this.picture.get(assetId)) return reply(404, {});
    const tasks = [...this.tasks.values()].filter(task => task.assetId === assetId);
    reply(200, this.picture.inContact(assetId) === false ? tasks.map(task => ({ ...task, stale: true })) : tasks);
  }

  queue(assetId: string, reply: Reply) {
    if (!this.picture.get(assetId)) return reply(404, {});
    reply(200, this.queues.get(assetId) ?? []);
  }

  move(id: string, body: unknown, reply: Reply) {
    const task = this.tasks.get(id);
    if (!task) return reply(404, {});
    const placement = readPlacement(body);
    if (!placement) return reply(400, {});
    if (task.state !== 'queued' ||
        !placed(this.queues.get(task.assetId) ?? [], id, placement)) return reply(409, {});
    reply(202, this.record({ ...task, pendingPlacement: placement, requestId: randomUUID() }));
  }

  confirmMove(id: string, gateway: string, body: unknown, reply: Reply) {
    const task = this.tasks.get(id);
    if (!task) return reply(404, {});
    if (this.picture.gatewayFor(task.assetId) !== gateway) return reply(403, {});
    if (!body || typeof body !== 'object' || !('requestId' in body)) return reply(400, {});
    if (!task.requestId || task.requestId !== body.requestId) return reply(409, {});
    const order = placed(this.queues.get(task.assetId) ?? [], id, task.pendingPlacement);
    if (!order) return reply(409, {});
    const { requestId, pendingPlacement, ...confirmed } = task;
    const result = this.record(confirmed, order);
    this.picture.heardFromAsset(task.assetId);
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
    if ('placement' in body && !placement) return reply(400, {});
    if (placement && !placed(this.queues.get(body.assetId) ?? [], '', placement)) return reply(409, {});
    reply(201, this.record({ taskId: randomUUID(), assetId: body.assetId, command, state: 'pending', ...(placement && { pendingPlacement: placement }) }));
  }

  cancel(id: string, reply: Reply) {
    const task = this.tasks.get(id);
    if (!task) return reply(404, {});
    if (finished(task.state)) return reply(409, { error: 'Task is already finished' });
    this.append({ type: 'taskCancelRequested', taskId: id, assetId: task.assetId });
    reply(202, {});
  }

  report(id: string, gateway: string, body: unknown, reply: Reply) {
    const task = this.tasks.get(id);
    if (!task) return reply(404, {});
    if (this.picture.gatewayFor(task.assetId) !== gateway) return reply(403, {});
    if (!body || typeof body !== 'object' || !('state' in body)) return reply(400, {});
    const { state } = body;
    if (state !== 'queued' && state !== 'running' && state !== 'done' && state !== 'failed' && state !== 'cancelled') return reply(400, {});
    const reason = 'reason' in body ? body.reason : undefined;
    if (state === 'failed' && (typeof reason !== 'string' || !reason.trim())) return reply(400, { error: 'Failure reason required' });
    if (state === task.state && reason === task.reason) {
      if (this.picture.inContact(task.assetId) === false) {
        this.picture.report(task.assetId, gateway, 'contact', { inContact: true }, this.append);
      }
      return reply(200, task);
    }
    if (state === 'running' && this.picture.get(task.assetId)?.reports.settings?.pause === true) return reply(409, { error: 'Asset is paused' });
    if (finished(task.state) ||
        (state === 'queued' && task.state !== 'pending') ||
        (state === 'running' && task.state !== 'queued') ||
        (state === 'done' && task.state !== 'running')) return reply(409, { error: 'Invalid Task transition' });
    const previous = this.queues.get(task.assetId) ?? [];
    const order = state === 'queued' ? placed(previous, id, task.pendingPlacement) : previous.filter(item => item !== id);
    if (!order) return reply(409, { error: 'Placement target has left the queue' });
    const { pendingPlacement, requestId, ...confirmed } = task;
    const result = this.record({ ...confirmed, state, ...(state === 'failed' && typeof reason === 'string' ? { reason } : {}) }, order);
    this.picture.heardFromAsset(task.assetId);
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
      handle: ({ reply }, [, id]) => tasks.cancel(id, reply) },
    { method: 'POST', path: /^\/tasks\/([^/]+)\/reports$/,
      handle: ({ apiKey, reply, withJson }, [, id]) => withJson(body => tasks.report(id, apiKey, body, reply)) }
  ];
}
