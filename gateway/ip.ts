import { WebSocketServer } from 'ws';
import { versionMismatch } from '../core/server/http/version.ts';
import { isObject } from './json.ts';

import { receiveObservations, type ObservationSink } from './observations.ts';

interface AssetState {
  wantedOrder: string[];
  tasks: unknown[];
  settings: unknown[];
}

export function startIp(host: string, port: number, secret: string,
  registerAsset: (identity: string, description: unknown) => Promise<AssetState>,
  observations: (identity: string) => ObservationSink) {
  const server = new WebSocketServer({ host, port, maxPayload: 0 });
  server.on('listening', () => console.log(JSON.stringify(server.address())));
  let pending = Promise.resolve();
  server.on('connection', socket => {
    socket.on('error', () => socket.terminate());
    socket.once('message', (data, binary) => {
      pending = pending.then(async () => {
        const frame: unknown = JSON.parse(data.toString());
        if (!isObject(frame) || !isObject(frame.record)) throw new Error('Invalid hello');
        const record = frame.record;
        if (binary || frame.kind !== 'hello' || typeof record.linkIdentity !== 'string'
            || !record.linkIdentity || record.secret !== secret) throw new Error('Invalid hello');
        const mismatch = versionMismatch('Asset', typeof record.protocolVersion === 'string' ? record.protocolVersion : undefined);
        if (mismatch) throw new Error(mismatch.error);
        const { linkIdentity, description } = record;
        const state = await registerAsset(linkIdentity, description);
        receiveObservations(socket, observations(linkIdentity));
        socket.send(JSON.stringify({ kind: 'welcome', record: {} }));
        socket.send(JSON.stringify({ kind: 'state', record: state }));
      }).catch(error => {
        socket.send(JSON.stringify({ kind: 'error', record: { reasons: [error instanceof Error ? error.message : 'Registration failed'] } }));
        socket.close();
      });
    });
  });
}
