import type { WebSocket } from 'ws';
import { validate } from '@atlas/protocol';
import { isObject } from './json.ts';

export interface ObservationSink {
  upload(name: string, bytes: Uint8Array<ArrayBuffer>): Promise<string>;
  observe(record: unknown): Promise<void>;
}

export function receiveFrames(socket: WebSocket, sink: ObservationSink,
  report: (kind: unknown, record: unknown) => Promise<string[]>) {
  let header: { name: string; size: number; ref: string } | undefined;
  let pending = Promise.resolve();
  socket.on('message', (data, binary) => {
    pending = pending.then(async () => {
      const expected = header;
      header = undefined;
      if (expected || binary) {
        if (!expected || !binary || !Buffer.isBuffer(data) || data.length !== expected.size) {
          throw new Error('Expected advertised Object bytes');
        }
        const objectId = await sink.upload(expected.name, new Uint8Array(data));
        socket.send(JSON.stringify({ kind: 'objectStored', record: { ref: expected.ref, objectId } }));
        return;
      }
      const frame: unknown = JSON.parse(data.toString());
      if (!isObject(frame)) throw new Error('Invalid frame');
      const record = frame.record;
      if (frame.kind === 'observation') {
        const reasons = validate('observation', record);
        if (reasons.length) {
          socket.send(JSON.stringify({ kind: 'error', record: { reasons } }));
          return;
        }
        await sink.observe(record);
      } else if (frame.kind === 'object' && isObject(record) && typeof record.name === 'string' && record.name
          && typeof record.ref === 'string' && typeof record.size === 'number'
          && Number.isSafeInteger(record.size) && record.size >= 0) {
        header = { name: record.name, size: record.size, ref: record.ref };
      } else {
        const reasons = await report(frame.kind, record);
        if (reasons.length) socket.send(JSON.stringify({ kind: 'error', record: { reasons } }));
      }
    }).catch(error => {
      socket.send(JSON.stringify({ kind: 'error', record: { reasons: [error instanceof Error ? error.message : 'Transfer failed'] } }));
    });
  });
}
