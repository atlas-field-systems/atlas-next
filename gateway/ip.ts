import type { AddressInfo } from 'node:net';
import { receiveAssetFrames, type AssetFrameSink } from './asset-frames.ts';
import type { AssetState } from './task-sync.ts';
import { WebSocket, WebSocketServer } from 'ws';
import { versionMismatch } from '../core/server/http/version.ts';
import { isObject } from './json.ts';

export function startIp(host: string, port: number, secret: string, toleranceMs: number,
  registerAsset: (identity: string, description: unknown) => Promise<void>,
  reportContact: (identity: string, inContact: boolean) => Promise<void>,
  subscribe: (identity: string, deliver: (state: AssetState) => void, signal: AbortSignal) => void,
  sink: (identity: string) => AssetFrameSink, listening: (address: AddressInfo) => void) {
  const server = new WebSocketServer({ host, port, maxPayload: 0 });
  server.on('listening', () => {
    const address = server.address();
    if (address && typeof address !== 'string') listening(address);
  });
  const active = new Map<string, WebSocket>();
  const reports = new Map<string, Promise<void>>();
  function contact(identity: string, inContact: boolean) {
    const report = (reports.get(identity) ?? Promise.resolve())
      .then(() => reportContact(identity, inContact))
      .catch(error => console.error('Could not report Asset contact', identity, error));
    reports.set(identity, report);
    void report.then(() => { if (reports.get(identity) === report) reports.delete(identity); });
  }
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
        const previous = active.get(linkIdentity);
        active.set(linkIdentity, socket);
        if (previous) previous.terminate();
        else contact(linkIdentity, true);
        let answered = true;
        let sequence = 0;
        socket.on('pong', data => { if (data.toString() === String(sequence)) answered = true; });
        function ping() {
          if (!answered) return socket.terminate();
          answered = false;
          socket.ping(String(++sequence));
        }
        ping();
        const timer = setInterval(ping, toleranceMs);
        socket.once('close', () => {
          clearInterval(timer);
          session.abort();
          if (active.get(linkIdentity) !== socket) return;
          active.delete(linkIdentity);
          contact(linkIdentity, false);
        });
        receiveAssetFrames(socket, sink(linkIdentity));
        socket.send(JSON.stringify({ kind: 'welcome', record: {} }));
        subscribe(linkIdentity, state => socket.send(JSON.stringify({ kind: 'state', record: state })), session.signal);
      }).catch(error => {
        refuse(error instanceof Error ? error.message : 'Registration failed');
      });
    });
  });
}
