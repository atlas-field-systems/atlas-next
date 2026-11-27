import type { AssetState } from './task-sync.ts';
import { WebSocket, WebSocketServer } from 'ws';
import { versionMismatch } from '../core/server/http/version.ts';
import { isObject } from './json.ts';

export function startIp(host: string, port: number, secret: string,
  registerAsset: (identity: string, description: unknown) => Promise<void>,
  report: (identity: string, kind: unknown, record: unknown) => Promise<string[]>,
  subscribe: (identity: string, deliver: (state: AssetState) => void, signal: AbortSignal) => void) {
  const server = new WebSocketServer({ host, port, maxPayload: 65536 });
  server.on('listening', () => console.log(JSON.stringify(server.address())));
  let pending = Promise.resolve();
  server.on('connection', socket => {
    socket.on('error', () => socket.terminate());
    function refuse(message: string) {
      if (socket.readyState !== WebSocket.OPEN) return;
      socket.send(JSON.stringify({ kind: 'error', record: { reasons: [message] } }));
      socket.close();
    }
    function beforeWelcome() { refuse('Unexpected frame before welcome'); }
    socket.once('message', (data, binary) => {
      socket.once('message', beforeWelcome);
      pending = pending.then(async () => {
        if (socket.readyState !== WebSocket.OPEN) return;
        const frame: unknown = JSON.parse(data.toString());
        if (!isObject(frame) || !isObject(frame.record)) throw new Error('Invalid hello');
        const record = frame.record;
        if (binary || frame.kind !== 'hello' || typeof record.linkIdentity !== 'string'
            || !record.linkIdentity) throw new Error('Invalid hello');
        if (secret !== '' && record.secret !== secret) throw new Error('Invalid shared secret');
        const mismatch = versionMismatch('Asset', typeof record.protocolVersion === 'string' ? record.protocolVersion : undefined);
        if (mismatch) throw new Error(mismatch.error);
        const { linkIdentity, description } = record;
        await registerAsset(linkIdentity, description);
        if (socket.readyState !== WebSocket.OPEN) return;
        socket.off('message', beforeWelcome);
        const session = new AbortController();
        socket.once('close', () => session.abort());
        let reports = Promise.resolve();
        socket.on('message', (data, binary) => {
          reports = reports.then(async () => {
            const next: unknown = JSON.parse(data.toString());
            if (binary || !isObject(next)) throw new Error('Expected report');
            const reasons = await report(linkIdentity, next.kind, next.record);
            if (reasons.length) socket.send(JSON.stringify({ kind: 'error', record: { reasons } }));
          }).catch(error => {
            socket.send(JSON.stringify({ kind: 'error', record: { reasons: [error instanceof Error ? error.message : 'Report failed'] } }));
          });
        });
        socket.send(JSON.stringify({ kind: 'welcome', record: {} }));
        subscribe(linkIdentity, state => socket.send(JSON.stringify({ kind: 'state', record: state })), session.signal);
      }).catch(error => {
        refuse(error instanceof Error ? error.message : 'Registration failed');
      });
    });
  });
}
