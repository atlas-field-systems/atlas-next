import type { AddressInfo } from 'node:net';
import { receiveAssetFrames, type AssetFrameSink, type AssetRegistrationResult, type AssetUpdate } from './asset-frames.ts';
import { WebSocket, WebSocketServer } from 'ws';
import { isRecord } from '../shared/record.ts';

// max-lines: 101
export function startIp(host: string, port: number, secret: string, toleranceMs: number,
  registerAsset: (identity: string, registration: unknown, version: unknown, signal: AbortSignal) => Promise<AssetRegistrationResult>,
  reportContact: (identity: string, inContact: boolean) => Promise<void>,
  subscribe: (identity: string, deliver: (update: AssetUpdate) => void, signal: AbortSignal) => void,
  sink: (identity: string) => AssetFrameSink, listening: (address: AddressInfo) => void) {
  const server = new WebSocketServer({ host, port, maxPayload: 0 });
  server.on('listening', () => {
    const address = server.address();
    if (address && typeof address !== 'string') listening(address);
  });
  const active = new Map<string, WebSocket>();
  function contact(identity: string, inContact: boolean) {
    void reportContact(identity, inContact)
      .catch(error => console.error('Could not report Asset contact', identity, error));
  }
  const pending = new Map<string, Promise<void>>();
  server.on('connection', /* max-lines: 83 */ socket => {
    const session = new AbortController();
    const helloDeadline = setTimeout(() => socket.terminate(), 10000);
    socket.once('close', () => {
      clearTimeout(helloDeadline);
      session.abort();
    });
    socket.on('error', () => socket.terminate());
    function refuse(...reasons: string[]) {
      if (socket.readyState !== WebSocket.OPEN) return;
      socket.send(JSON.stringify({ kind: 'error', record: { reasons } }));
      socket.close();
    }
    function beforeWelcome() { refuse('Unexpected frame before welcome'); }
    socket.once('message', (data, binary) => {
      socket.once('message', beforeWelcome);
      async function handshake() {
        // Bound JSON parsing during registration only.
        const bytes = Array.isArray(data) ? data.reduce((n, part) => n + part.length, 0) : data.byteLength;
        if (binary || bytes > 1024 * 1024) throw new Error('Invalid hello');
        const frame: unknown = JSON.parse(data.toString());
        if (!isRecord(frame) || !isRecord(frame.record)) throw new Error('Invalid hello');
        const record = frame.record;
        if (frame.kind !== 'hello' || typeof record.linkIdentity !== 'string'
            || !record.linkIdentity) throw new Error('Invalid hello');
        if (secret !== '' && record.secret !== secret) throw new Error('Invalid shared secret');
        const { linkIdentity, description, availableCommands, protocolVersion } = record;
        const previousRegistration = pending.get(linkIdentity);
        const registration = (async () => {
          await previousRegistration?.catch(() => {});
          if (socket.readyState !== WebSocket.OPEN) return;
          await welcome(linkIdentity, { description, availableCommands }, protocolVersion);
        })();
        pending.set(linkIdentity, registration);
        try {
          await registration;
        } finally {
          if (pending.get(linkIdentity) === registration) pending.delete(linkIdentity);
        }
      }
      async function welcome(linkIdentity: string, registration: unknown, protocolVersion: unknown) {
        const registered = await registerAsset(linkIdentity, registration, protocolVersion, session.signal);
        if ('reasons' in registered) return refuse(...registered.reasons);
        if (socket.readyState !== WebSocket.OPEN) return;
        clearTimeout(helloDeadline);
        socket.off('message', beforeWelcome);
        const previous = active.get(linkIdentity);
        active.set(linkIdentity, socket);
        if (previous) previous.terminate();
        else contact(linkIdentity, true);
        let answered = true;
        let sequence = 0;
        const contactDeadline = setTimeout(() => socket.terminate(), toleranceMs);
        socket.on('pong', data => {
          if (!answered && data.toString() === String(sequence)) {
            answered = true;
            contactDeadline.refresh();
          }
        });
        function ping() {
          if (!answered) return;
          answered = false;
          socket.ping(String(++sequence));
        }
        ping();
        const timer = setInterval(ping, Math.max(1, Math.floor(toleranceMs / 2)));
        socket.once('close', () => {
          clearInterval(timer);
          clearTimeout(contactDeadline);
          if (active.get(linkIdentity) !== socket) return;
          active.delete(linkIdentity);
          contact(linkIdentity, false);
        });
        receiveAssetFrames(socket, sink(linkIdentity));
        const send = (update: AssetUpdate) => socket.send(JSON.stringify(update));
        send({ kind: 'welcome', record: registered });
        subscribe(linkIdentity, send, session.signal);
      }
      void handshake().catch(error => {
        refuse(error instanceof Error ? error.message : 'Registration failed');
      });
    });
  });
  return server;
}
