import type { Route } from './routing.ts';
import { randomUUID } from 'node:crypto';
import { validate } from '@atlas/protocol';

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
}
type Reply = (status: number, body: unknown) => void;

export class Tasks {
  readonly assets = new Map<string, { commands: readonly string[]; gateway: string }>();
  private tasks = new Map<string, Task>();
  private append: (event: object) => void;

  constructor(append: (event: object) => void) {
    this.append = append;
  }

  private record(task: Task) {
    this.append({ type: 'task', ...task });
    this.tasks.set(task.taskId, task);
    return task;
  }

  list(assetId: string, reply: Reply) {
    if (!this.assets.has(assetId)) return reply(404, {});
    reply(200, [...this.tasks.values()].filter(task => task.assetId === assetId));
  }

  create(body: unknown, reply: Reply) {
    if (!body || typeof body !== 'object' || !('assetId' in body) || typeof body.assetId !== 'string' ||
        !('command' in body)) return reply(400, { error: 'Expected assetId and command' });
    const command = body.command;
    const reasons = validate('command', command);
    if (reasons.length || !command || typeof command !== 'object' || !('name' in command) ||
        typeof command.name !== 'string') return reply(400, { reasons });
    const asset = this.assets.get(body.assetId);
    if (!asset) return reply(404, {});
    if (!asset.commands.includes(command.name)) return reply(400, { error: 'Asset does not support this Command' });
    reply(201, this.record({ taskId: randomUUID(), assetId: body.assetId, command, state: 'pending' }));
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
    if (this.assets.get(task.assetId)?.gateway !== gateway) return reply(403, {});
    if (!body || typeof body !== 'object' || !('state' in body)) return reply(400, {});
    const { state } = body;
    if (state !== 'queued' && state !== 'running' && state !== 'done' && state !== 'failed' && state !== 'cancelled') return reply(400, {});
    const reason = 'reason' in body ? body.reason : undefined;
    if (state === 'failed' && (typeof reason !== 'string' || !reason.trim())) return reply(400, { error: 'Failure reason required' });
    if (state === task.state && reason === task.reason) return reply(200, task);
    if (finished(task.state) ||
        (state === 'queued' && task.state !== 'pending') ||
        (state === 'running' && task.state !== 'queued') ||
        (state === 'done' && task.state !== 'running')) return reply(409, { error: 'Invalid Task transition' });
    reply(200, this.record({ ...task, state, ...(state === 'failed' && typeof reason === 'string' ? { reason } : {}) }));
  }
}

export function taskRoutes(tasks: Tasks): Route[] {
  return [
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
