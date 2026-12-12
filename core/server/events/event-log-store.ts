import { randomUUID } from 'node:crypto';
import { appendFileSync, closeSync, fsyncSync, ftruncateSync, openSync, readSync } from 'node:fs';

interface EventLogFile {
  read(offset: number, length: number): string;
  append(bytes: Buffer): void;
  sync(): void;
  truncate(length: number): void;
  close(): void;
}

type Replay = { kind: 'ready'; readonly remaining: number; next(): string | undefined } |
  { kind: 'wrongRun' | 'invalidCursor' };
type Subscriber = (frames: readonly string[], events: readonly object[]) => void;

const pageBytes = 64 * 1024;

// Cursor numbers count events. Index whole lines by byte position so a reader
// can seek to a cursor without retaining every record or scanning from the start.
class EventPages {
  private readonly starts = [{ first: 0, offset: 0 }];
  count = 0;
  byteLength = 0;

  commit(lines: readonly string[]) {
    for (const line of lines) {
      const size = Buffer.byteLength(line) + 1;
      const start = this.starts[this.starts.length - 1].offset;
      if (this.byteLength > start && this.byteLength + size - start > pageBytes) {
        this.starts.push({ first: this.count, offset: this.byteLength });
      }
      this.byteLength += size;
      this.count++;
    }
  }

  load(file: EventLogFile, index: number) {
    let low = 0;
    let high = this.starts.length;
    while (high - low > 1) {
      const middle = Math.floor((low + high) / 2);
      if (this.starts[middle].first <= index) low = middle;
      else high = middle;
    }
    const { first, offset } = this.starts[low];
    const end = this.starts[high]?.offset ?? this.byteLength;
    return { first, lines: file.read(offset, end - offset).trimEnd().split('\n') };
  }
}

export function openEventLogFile(path: string): EventLogFile {
  const file = openSync(path, 'a+');
  return {
    read(offset, length) {
      const buffer = Buffer.allocUnsafe(length);
      let filled = 0;
      while (filled < length) {
        const size = readSync(file, buffer, filled, length - filled, offset + filled);
        if (!size) throw new Error('Incomplete event log');
        filled += size;
      }
      return buffer.toString();
    },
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
  const pages = new EventPages();
  function frame(line: string, sequence: number) {
    return JSON.stringify({ ...JSON.parse(line), cursor: runId + '.' + sequence });
  }
  const listeners = new Set<Subscriber>();
  let status: 'open' | 'failed' | 'closed' = 'open';

  return {
    append(...events: object[]) {
      if (status !== 'open') throw new Error('Event log is closed');
      if (!events.length) return;
      const lines = events.map(event => JSON.stringify(event));
      const frames = lines.map((line, index) => frame(line, pages.count + index + 1));
      const bytes = Buffer.from(lines.join('\n') + '\n');
      try {
        file.append(bytes);
        file.sync();
      } catch (error) {
        try {
          file.truncate(pages.byteLength);
          file.sync();
        } catch {
          status = 'failed';
          stop();
        }
        throw error;
      }
      pages.commit(lines);
      for (const listener of listeners) {
        try { listener(frames, events); }
        catch (error) {
          try { onSubscriberError?.(error); }
          catch { /* Diagnostic failures cannot undo a commit. */ }
        }
      }
    },
    subscribe(listener: Subscriber) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    read(after: string | null): Replay {
      const saved = after?.match(/^([a-f0-9-]+)\.(\d+)$/);
      if (after && after !== '0' && saved?.[1] !== runId) return { kind: 'wrongRun' };
      let index = after === null ? pages.count : Number(saved?.[2] ?? after);
      if (after === '' || index > pages.count) return { kind: 'invalidCursor' };
      let page: ReturnType<EventPages['load']> | undefined;
      return {
        kind: 'ready',
        get remaining() { return pages.count - index; },
        next() {
          if (index >= pages.count) return;
          if (!page || index >= page.first + page.lines.length) page = pages.load(file, index);
          const next = frame(page.lines[index - page.first], index + 1);
          index++;
          return next;
        }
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
