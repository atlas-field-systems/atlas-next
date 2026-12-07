import { randomUUID } from 'node:crypto';
import { appendFileSync, closeSync, fsyncSync, ftruncateSync, openSync } from 'node:fs';

interface EventLogFile {
  append(bytes: Buffer): void;
  sync(): void;
  truncate(length: number): void;
  close(): void;
}

type Replay = { kind: 'ready'; readonly remaining: number; next(): string | undefined } |
  { kind: 'wrongRun' | 'invalidCursor' };

export function openEventLogFile(path: string): EventLogFile {
  const file = openSync(path, 'a');
  return {
    append: bytes => appendFileSync(file, bytes),
    sync: () => fsyncSync(file),
    truncate: length => ftruncateSync(file, length),
    close: () => closeSync(file)
  };
}

export function createEventLogStore({ path, stop, onSubscriberError, openFile = openEventLogFile }: {
  path: string;
  stop: () => void;
  onSubscriberError?: (error: unknown) => void;
  openFile?: (path: string) => EventLogFile;
}) {
  const file = openFile(path);
  const runId = randomUUID();
  const entries: string[] = [];
  const listeners = new Set<(entries: readonly string[]) => void>();
  let committedLength = 0;
  let status: 'open' | 'failed' | 'closed' = 'open';

  return {
    append(...events: object[]) {
      if (status !== 'open') throw new Error('Event log is closed');
      if (!events.length) return;
      const lines = events.map(event => JSON.stringify(event));
      const frames = lines.map((line, index) =>
        JSON.stringify({ ...JSON.parse(line), cursor: runId + '.' + (entries.length + index + 1) }));
      const bytes = Buffer.from(lines.join('\n') + '\n');
      try {
        file.append(bytes);
        file.sync();
      } catch (error) {
        try {
          file.truncate(committedLength);
          file.sync();
        } catch {
          status = 'failed';
          stop();
        }
        throw error;
      }
      committedLength += bytes.length;
      for (const frame of frames) entries.push(frame);
      for (const listener of listeners) {
        try { listener(frames); }
        catch (error) {
          try { onSubscriberError?.(error); }
          catch { /* Diagnostic failures cannot undo a commit. */ }
        }
      }
    },
    subscribe(listener: (entries: readonly string[]) => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    read(after: string | null): Replay {
      const saved = after?.match(/^([a-f0-9-]+)\.(\d+)$/);
      if (after && after !== '0' && saved?.[1] !== runId) return { kind: 'wrongRun' };
      let index = after === null ? entries.length : Number(saved?.[2] ?? after);
      if (after === '' || index > entries.length) return { kind: 'invalidCursor' };
      return {
        kind: 'ready',
        get remaining() { return entries.length - index; },
        next() { return index < entries.length ? entries[index++] : undefined; }
      };
    },
    close() {
      if (status === 'closed') return;
      status = 'closed';
      listeners.clear();
      file.close();
    }
  };
}

export type EventLogStore = ReturnType<typeof createEventLogStore>;
