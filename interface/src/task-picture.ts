import type { Picture } from '../../shared/picture-replica';

export type TaskRow = Picture['tasks'][number];
export type Task = TaskRow['task'];
export type TaskQueue = Picture['taskQueues'][number];

export const commandNames = { 'move-to': 'Move To', 'return-home': 'Return home', takeoff: 'Take off', land: 'Land' };
