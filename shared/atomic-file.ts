import { randomUUID } from 'node:crypto';
import { closeSync, fsyncSync, openSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

function syncPath(path: string) {
  const descriptor = openSync(path, 'r');
  try { fsyncSync(descriptor); }
  finally { closeSync(descriptor); }
}

// Moves a file and makes the new name survive a crash. Windows cannot fsync a directory.
// Throws only when the file did not move: callers treat a throw as "nothing changed", so once the rename
// has happened a failed directory sync is ignored rather than reported as a failed move.
export function renameDurable(from: string, to: string) {
  renameSync(from, to);
  if (process.platform === 'win32') return;
  for (const dir of new Set([dirname(to), dirname(from)])) {
    try { syncPath(dir); }
    catch { /* The move stands; only its durability across a crash is unconfirmed. */ }
  }
}

// Makes a finished temporary file the contents of `path`, whole or not at all, even across a crash.
export function publishFile(temp: string, path: string) {
  syncPath(temp);
  renameDurable(temp, path);
}

export function writeFileAtomic(path: string, data: string | Uint8Array, mode?: number) {
  const temp = path + '.' + randomUUID();
  try {
    writeFileSync(temp, data, { mode, flag: 'wx' });
    publishFile(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}
