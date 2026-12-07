import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, type IncomingMessage } from 'node:http';
import { json } from 'node:stream/consumers';
import type { TestContext } from 'node:test';
import { isAssetRegistration, isCommandAvailability, protocolVersion, type AssetRegistration } from '@atlas/protocol';
import { WebSocketServer, type WebSocket } from 'ws';
import type { Picture } from '../../shared/picture-replica.ts';
import { isRecord } from '../../shared/record.ts';

type Asset = AssetRegistration & {
  assetId: string;
  gatewayId: string;
  inContact: boolean;
  requestedSettings: [];
  reports: Record<string, unknown>;
};

type Request = { path: string; method: string; gatewayId: string | undefined; key: string | undefined; body: unknown };
type Reply = { status: number; body: unknown };

export async function startFakeCore(t: TestContext) {
  const apiKey = 'test-core-key';
  let gatewayId = crypto.randomUUID();
  let assetNumber = 0;
  let available = true;
  let pictureAvailable = true;
  const assets = new Map<string, Asset>();
  const receipts = new Map<string, string>();
  const dropped = new Map<string, () => void>();
  const held = new Map<string, {
    when: 'before' | 'after' | 'body'; wait(request: Request): Promise<void>; beforeReply(): void;
  }>();
  const releases = new Set<() => void>();
  const replies = new Map<string, Reply>();
  const requests: Request[] = [];
  const writes: Request[] = [];
  let lastWrite: { key: string; reply: Reply } | undefined;
  let tasks: Picture['tasks'] = [];
  const silent = new WeakSet<WebSocket>();
  const pictures = new WebSocketServer({ noServer: true, autoPong: false });

  function taskQueue(assetId: string) {
    return { assetId, queue: [], wanted: tasks.filter(row => row.task.assetId === assetId).map(row => row.task.taskId),
      awaitingAsset: false, stale: false };
  }

  function publish(frame: unknown) {
    for (const socket of pictures.clients) {
      if (!silent.has(socket)) socket.send(JSON.stringify(frame));
    }
  }

  function disconnectPictures() {
    for (const socket of pictures.clients) socket.terminate();
  }

  function record(incoming: IncomingMessage, body?: unknown): Request {
    assert.equal(incoming.headers.authorization, 'Bearer ' + apiKey);
    assert.equal(incoming.headers['atlas-protocol-version'], protocolVersion);
    assert.equal(incoming.headers['atlas-asset-protocol-version'], protocolVersion);
    const gatewayId = incoming.headers['atlas-gateway-id'];
    const key = incoming.headers['idempotency-key'];
    assert.ok(gatewayId === undefined || typeof gatewayId === 'string');
    assert.ok(key === undefined || typeof key === 'string');
    const request = { path: incoming.url ?? '/', method: incoming.method ?? '', body, gatewayId, key };
    requests.push(request);
    return request;
  }

  function handle(request: Request): Reply {
    const { path, method, body, key, gatewayId: presentedId } = request;
    if (presentedId !== gatewayId && (presentedId || path !== '/gateways/registrations')) {
      return { status: 404, body: { error: 'Unknown gateway' } };
    }
    if (path === '/gateways/registrations') {
      assert.equal(method, 'POST');
      return { status: presentedId ? 200 : 201, body: { gatewayId } };
    }
    if (path === '/registrations') {
      assert.equal(method, 'POST');
      if (isRecord(body) && typeof body.assetId === 'string' && assets.has(body.assetId)) {
        return { status: 200, body: { assetId: body.assetId } };
      }
      assert.ok(key && isAssetRegistration(body));
      const existing = receipts.get(key);
      if (existing) return { status: 200, body: { assetId: existing } };
      const assetId = 'A' + ++assetNumber;
      const asset: Asset = { ...body, assetId, gatewayId, inContact: false, requestedSettings: [], reports: {} };
      assets.set(assetId, asset);
      receipts.set(key, assetId);
      publish({ type: 'pictureChange', changed: { assets: [asset], taskQueues: [taskQueue(assetId)] }, removed: {} });
      return { status: 201, body: { assetId } };
    }

    const [collection, assetId, category, kind] = path.slice(1).split('/');
    const asset = assets.get(assetId);
    if (collection === 'assets' && asset) {
      if (method === 'GET') return { status: 200, body: asset };
      assert.equal(category, 'reports');
      if (key && lastWrite?.key === key) return lastWrite.reply;
      if (kind === 'contact') {
        assert.ok(isRecord(body) && typeof body.inContact === 'boolean');
        asset.inContact = body.inContact;
      } else if (kind === 'commandAvailability') {
        assert.ok(isCommandAvailability(body));
        asset.availableCommands = body.availableCommands;
      } else {
        asset.reports[kind] = body;
      }
      writes.push(request);
      const reply = { status: 200, body: {} };
      if (key) lastWrite = { key, reply };
      return reply;
    }
    return { status: 404, body: { error: 'Not found' } };
  }

  const server = createServer(async (incoming, response) => {
    try {
      const request = record(incoming, incoming.method === 'POST' ? await json(incoming) : undefined);
      const { path } = request;
      const hold = held.get(path);
      held.delete(path);
      if (hold?.when === 'before') await hold.wait(request);
      const scriptedReply = replies.get(path);
      replies.delete(path);
      const reply = available
        ? scriptedReply ?? handle(request)
        : { status: 503, body: { error: 'Core unavailable' } };
      if (hold?.when === 'after') await hold.wait(request);
      hold?.beforeReply();
      const drop = reply.status < 300 && dropped.get(path);
      if (drop) {
        dropped.delete(path);
        response.destroy();
        drop();
      } else {
        response.writeHead(reply.status, { 'content-type': 'application/json' });
        if (hold?.when === 'body') {
          response.flushHeaders();
          await hold.wait(request);
        }
        response.end(JSON.stringify(reply.body));
      }
    } catch (error) {
      t.diagnostic(String(error));
      response.writeHead(400).end('{}');
    }
  });
  server.on('upgrade', (incoming, socket, head) => {
    const request = record(incoming);
    assert.equal(request.path, '/events?stream=picture');
    if (!available || !pictureAvailable) {
      socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      return;
    }
    if (request.gatewayId !== gatewayId) {
      const body = JSON.stringify({ error: 'Unknown gateway' });
      socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Type: application/json\r\n' +
        'Content-Length: ' + Buffer.byteLength(body) + '\r\n\r\n' + body);
      return;
    }
    pictures.handleUpgrade(incoming, socket, head, peer => {
      peer.on('ping', data => { if (!silent.has(peer)) peer.pong(data); });
      peer.send(JSON.stringify({
        type: 'picture', gateways: [], assets: [...assets.values()], tasks, observations: [], geoFeatures: [], objects: [],
        taskQueues: [...assets.keys()].map(taskQueue)
      }));
    });
  });
  t.after(() => {
    for (const release of releases) release();
    disconnectPictures();
    pictures.close();
    return new Promise<void>((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
      server.closeAllConnections();
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  return {
    url: new URL('http://127.0.0.1:' + address.port), apiKey,
    assets: () => [...assets.values()],
    requests: () => [...requests],
    writes: () => [...writes],
    replyOnce(path: string, reply: Reply) { replies.set(path, reply); },
    setTasks(next: Picture['tasks']) {
      const nextIds = new Set(next.map(({ task }) => task.taskId));
      const removed = tasks.map(({ task }) => task.taskId).filter(taskId => !nextIds.has(taskId));
      tasks = next;
      publish({ type: 'pictureChange', changed: { tasks, taskQueues: [...assets.keys()].map(taskQueue) },
        removed: { tasks: removed } });
    },
    async silencePicture() {
      const [peer] = pictures.clients;
      assert.ok(peer);
      silent.add(peer);
      await once(peer, 'ping', { signal: t.signal });
    },
    setAvailable(online: boolean) {
      available = online;
      if (!online) disconnectPictures();
    },
    setPictureAvailable(online: boolean) {
      pictureAvailable = online;
      if (!online) disconnectPictures();
    },
    startRun() {
      gatewayId = crypto.randomUUID();
      assets.clear();
      receipts.clear();
      tasks = [];
      lastWrite = undefined;
      disconnectPictures();
    },
    holdNext(path: string, when: 'before' | 'after' | 'body' = 'before') {
      const arrived = Promise.withResolvers<Request>();
      const heldReply = Promise.withResolvers<void>();
      const requestsBeforeReply = Promise.withResolvers<Request[]>();
      releases.add(heldReply.resolve);
      held.set(path, {
        when,
        wait(request) {
          arrived.resolve(request);
          return heldReply.promise;
        },
        beforeReply() { requestsBeforeReply.resolve([...requests]); }
      });
      return { arrived: arrived.promise, requestsBeforeReply: requestsBeforeReply.promise, release() {
        releases.delete(heldReply.resolve);
        heldReply.resolve();
      } };
    },
    dropReplyAfterAccepting(path: string) {
      const droppedReply = Promise.withResolvers<void>();
      dropped.set(path, droppedReply.resolve);
      return droppedReply.promise;
    }
  };
}
