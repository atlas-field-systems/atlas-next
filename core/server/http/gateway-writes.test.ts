import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createGatewayWriteReplay } from './gateway-writes.ts';

type Replay = ReturnType<typeof createGatewayWriteReplay>;
const queued = {
  kind: 'queued', gatewayId: randomUUID(), url: '/objects?name=image', key: 'first',
  discardBody() {}, requireKey() {}
} satisfies Parameters<Replay>[0];

async function send(replay: Replay, request: Parameters<Replay>[0], handle: Parameters<Replay>[1]) {
  let result: { status: number; body: unknown } | undefined;
  await replay(request, handle, (status, body) => { result = { status, body }; });
  return result;
}

test('identical in-flight gateway writes do the work once and return the same result', async () => {
  const replay = createGatewayWriteReplay();
  const uploaded = Promise.withResolvers<void>();
  let uploads = 0;
  const upload: Parameters<Replay>[1] = async reply => {
    const objectId = 'O' + (++uploads);
    await uploaded.promise;
    reply(201, { objectId });
  };
  const original = send(replay, queued, upload);
  const duplicate = send(replay, queued, upload);
  uploaded.resolve();
  assert.deepEqual(await Promise.all([original, duplicate]), [
    { status: 201, body: { objectId: 'O1' } }, { status: 201, body: { objectId: 'O1' } }
  ]);
  assert.equal(uploads, 1);
});

test('a later accepted queued write expires the earlier receipt', async () => {
  const replay = createGatewayWriteReplay();
  assert.deepEqual(await send(replay, queued, reply => reply(201, { objectId: 'O1' })),
    { status: 201, body: { objectId: 'O1' } });
  assert.deepEqual(await send(replay, queued, () => assert.fail('The first receipt should still replay')),
    { status: 201, body: { objectId: 'O1' } });

  assert.deepEqual(await send(replay, { ...queued, key: 'later' }, reply => reply(201, { objectId: 'O2' })),
    { status: 201, body: { objectId: 'O2' } });
  assert.deepEqual(await send(replay, queued, reply => reply(201, { objectId: 'O3' })),
    { status: 201, body: { objectId: 'O3' } });
});

test('a registration receipt survives later queued writes', async () => {
  const replay = createGatewayWriteReplay();
  const registration = { ...queued, kind: 'registration', url: '/registrations' } satisfies Parameters<Replay>[0];
  assert.deepEqual(await send(replay, registration, reply => reply(201, { assetId: 'A1' })),
    { status: 201, body: { assetId: 'A1' } });

  assert.deepEqual(await send(replay, queued, reply => reply(201, { objectId: 'O1' })),
    { status: 201, body: { objectId: 'O1' } });
  assert.deepEqual(await send(replay, { ...queued, key: 'later' }, reply => reply(201, { objectId: 'O2' })),
    { status: 201, body: { objectId: 'O2' } });
  assert.deepEqual(await send(replay, registration, () => assert.fail('Registration should replay')),
    { status: 201, body: { assetId: 'A1' } });
});

test('a rejected write is judged fresh when it is retried with the same key', async () => {
  const replay = createGatewayWriteReplay();
  const conflict = { error: 'Invalid Task transition' };
  assert.deepEqual(await send(replay, queued, reply => reply(409, conflict)), { status: 409, body: conflict });

  assert.deepEqual(await send(replay, queued, reply => reply(200, { state: 'running' })),
    { status: 200, body: { state: 'running' } });
});

test('gateways using the same key get their own in-flight results and receipts', async () => {
  const replay = createGatewayWriteReplay();
  const peer = { ...queued, gatewayId: randomUUID() };
  const [first, second] = await Promise.all([
    send(replay, queued, reply => reply(201, { objectId: 'O1' })),
    send(replay, peer, reply => reply(201, { objectId: 'O2' }))
  ]);
  assert.deepEqual(first, { status: 201, body: { objectId: 'O1' } });
  assert.deepEqual(second, { status: 201, body: { objectId: 'O2' } });
  assert.deepEqual(await send(replay, queued, () => assert.fail('The first gateway should replay')),
    { status: 201, body: { objectId: 'O1' } });
  assert.deepEqual(await send(replay, peer, () => assert.fail('The second gateway should replay')),
    { status: 201, body: { objectId: 'O2' } });
});
