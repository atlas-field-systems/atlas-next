import { validate } from '@atlas/protocol';

type Waiting = 'pending' | 'queued';
type Running = { state: 'running'; reason?: string };
type Outcome = { state: 'done' | 'cancelled'; reason?: string } | { state: 'failed'; reason: string };

interface TaskFields {
  taskId: string;
  assetId: string;
  command: object;
}

export type Task = TaskFields & (
  (({ state: Waiting; reason?: never } | Running) & { cancelRequested?: true }) |
  (Outcome & { cancelRequested?: never })
);

type Progress = Running | Outcome;
type TaskEvent =
  | { kind: 'queueReported' }
  | { kind: 'cancelRequested' }
  | { kind: 'progressReported'; progress: Progress };

export function isWaiting(task: Task) {
  return task.state === 'pending' || task.state === 'queued';
}

function isFinished(task: Task): task is TaskFields & Outcome {
  return task.state === 'done' || task.state === 'failed' || task.state === 'cancelled';
}

export function readProgress(taskId: string, report: unknown): Progress | undefined {
  if (!report || typeof report !== 'object' || 'taskId' in report ||
      validate('taskStateReport', { taskId, ...report }).length || !('state' in report)) return;
  const { state } = report;
  const reason = 'reason' in report && typeof report.reason === 'string' ? report.reason : undefined;
  if (state === 'failed' && reason !== undefined) return { state, reason };
  if (state === 'running' || state === 'done' || state === 'cancelled') {
    return { state, ...(reason !== undefined && { reason }) };
  }
}

// A no-op returns the same Task. A conflicting event returns undefined.
export function transitionTask(task: Task, event: TaskEvent): Task | undefined {
  switch (event.kind) {
    case 'queueReported':
      // Queue reports confirm pending Tasks. An omitted Task keeps its last state (D76).
      return task.state === 'pending' ? { ...task, state: 'queued' } : task;
    case 'cancelRequested':
      if (isFinished(task)) return;
      return task.cancelRequested ? task : { ...task, cancelRequested: true };
    case 'progressReported': {
      const { progress } = event;
      if (isFinished(task)) return progress.state === task.state && progress.reason === task.reason ? task : undefined;
      if (progress.state === task.state) return task;
      const { state, reason, cancelRequested, ...fields } = task;
      if (progress.state === 'running' && cancelRequested) return { ...fields, ...progress, cancelRequested };
      return { ...fields, ...progress };
    }
    default: {
      const unhandled: never = event;
      throw new Error('Unhandled Task event ' + String(unhandled));
    }
  }
}
