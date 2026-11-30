import { validate } from '../../protocol/index';

export type TaskState = 'pending' | 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
export type Command =
  | { name: 'return-home' | 'takeoff' | 'land' }
  | { name: 'move-to'; latitude: number; longitude: number; altitude?: number };

export interface Task {
  taskId: string;
  assetId: string;
  command: Command;
  state: TaskState;
  reason?: string;
}

export interface TaskRow {
  task: Task;
  requests: { cancelRequested?: true };
}

export interface TaskQueue {
  assetId: string;
  queue: string[];
  wanted: string[];
  awaitingAsset: boolean;
  stale: boolean;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function taskRows(value: unknown): TaskRow[] {
  if (!Array.isArray(value) || !value.every((row: unknown): row is TaskRow =>
    record(row) && validate('task', row.task).length === 0 && record(row.requests) &&
    (row.requests.cancelRequested === undefined || row.requests.cancelRequested === true)
  )) throw new Error('Invalid Task in Picture');
  return value;
}

export function queueRows(value: unknown): TaskQueue[] {
  if (!Array.isArray(value) || !value.every((row: unknown): row is TaskQueue =>
    record(row) && typeof row.assetId === 'string' &&
    Array.isArray(row.queue) && row.queue.every((id: unknown) => typeof id === 'string') &&
    Array.isArray(row.wanted) && row.wanted.every((id: unknown) => typeof id === 'string') &&
    typeof row.awaitingAsset === 'boolean' && typeof row.stale === 'boolean'
  )) throw new Error('Invalid Task queue in Picture');
  return value;
}


export const commandNames = { 'move-to': 'Move To', 'return-home': 'Return home', takeoff: 'Take off', land: 'Land' };
