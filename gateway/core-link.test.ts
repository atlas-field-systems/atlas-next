import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { getCACertificates, setDefaultCACertificates } from 'node:tls';
import { join } from 'node:path';
import { startTestCore } from '../core/server/testing/harness.ts';
import { pointObservation } from '../core/server/testing/point-observation.ts';
import { GatewayAssets } from './gateway-assets.ts';
import { startCoreLink } from './core-link.ts';
import { protocolVersion, reportKinds } from '@atlas/protocol';
import { isRecord } from '../shared/record.ts';

function coreLinkOptions(t: TestContext, core: Awaited<ReturnType<typeof startTestCore>>) {
  const authorities = getCACertificates();
  setDefaultCACertificates([...authorities, core.cert.toString()]);
  t.after(() => setDefaultCACertificates(authorities));
  return {
    coreUrl: core.url.href, apiKey: core.apiKey, path: join(core.dataDir, 'gateway.state'), retryRegistration: false, event() {}
  };
}

const aircraft = { type: 'quadcopter', commands: ['takeoff', 'land'], reports: [], settings: [] };

test('the gateway refuses undeclared Asset reports before sending them to Core', { timeout: 10000 }, async t => {
  const core = await startTestCore(t);
  const diagnostics: string[] = [];
  const link = await startCoreLink({ ...coreLinkOptions(t, core), assets: new GatewayAssets(),
    diagnostic: message => diagnostics.push(message) });
  t.after(() => link.close());
  const registration = await link.registerAsset('quad', {
    description: { ...aircraft, reports: ['battery'] }, availableCommands: aircraft.commands
  }, protocolVersion, AbortSignal.timeout(5000));
  assert.ok('assetId' in registration);
  const { assetId } = registration;

  const sink = link.sink('quad');
  const position = { latitude: 42, longitude: -73, altitude: 10, heading: 0 };
  assert.deepEqual(await sink.report('report', { kind: 'position', payload: position }), ['Unsupported report kind']);
  assert.deepEqual(await sink.observe(pointObservation), ['Unsupported report kind']);
  const battery = { percent: 50 };
  assert.deepEqual(await sink.report('report', { kind: 'battery', payload: battery }), []);

  assert.deepEqual(diagnostics, [
    `Asset ${assetId} report "position" refused: Unsupported report kind`,
    `Asset ${assetId} report "observation" refused: Unsupported report kind`,
  ]);
  const events = await core.events(event => event.assetId === assetId && event.kind === 'battery');
  const reports = events.filter(event => event.type === 'report' && event.assetId === assetId);
  assert.deepEqual(reports.map(({ kind, payload }) => ({ kind, payload })), [{ kind: 'battery', payload: battery }]);
});

test('the gateway accepts declared Observations only in observation frames', { timeout: 10000 }, async t => {
  const core = await startTestCore(t);
  const link = await startCoreLink({ ...coreLinkOptions(t, core), assets: new GatewayAssets() });
  t.after(() => link.close());
  const registration = await link.registerAsset('quad', {
    description: { ...aircraft, reports: ['observation'] }, availableCommands: aircraft.commands
  }, protocolVersion, AbortSignal.timeout(5000));
  assert.ok('assetId' in registration);

  const refused = await link.sink('quad').report('report', { kind: 'observation', payload: pointObservation });
  const accepted = { ...pointObservation, observedAt: '2026-11-29T14:04:00.000Z' };
  assert.deepEqual(await link.sink('quad').observe(accepted), []);

  const { status, body } = await core.commandInterface.send('/picture');
  assert.equal(status, 200);
  assert.ok(body && typeof body === 'object' && 'observations' in body && Array.isArray(body.observations));
  assert.equal(body.observations.length, 1);
  assert.partialDeepStrictEqual(body.observations,
    [{ assetId: registration.assetId, payload: accepted }]);
  assert.deepEqual(refused, ['Unsupported report kind']);
});

test('Core link delivers requested settings without a Fieldlink', { timeout: 10000 }, async t => {
  const core = await startTestCore(t);
  const assets = new GatewayAssets();
  const link = await startCoreLink({ ...coreLinkOptions(t, core), assets });
  t.after(() => link.close());
  const signal = AbortSignal.timeout(5000);
  const description = { type: 'sensor', commands: [], reports: ['setting'], settings: ['pause'] };
  await link.registerAsset('sensor-1', { description, availableCommands: [] }, protocolVersion, signal);
  const asset = assets.get('sensor-1');
  assert.ok(asset);
  const updated = Promise.withResolvers<unknown[]>();
  link.subscribe('sensor-1', frame => {
    if (frame.kind === 'state' && frame.record.settings.length) updated.resolve(frame.record.settings);
  }, signal);
  const setting = { name: 'pause', value: true };
  assert.equal((await core.commandInterface.send('/assets/' + asset.assetId + '/settings', setting)).status, 202);
  assert.deepEqual(await updated.promise, [setting]);
});

test('Core link sends an Asset its wanted order, Task requests and requested settings', { timeout: 10000 }, async t => {
  const core = await startTestCore(t);
  const assets = new GatewayAssets();
  const link = await startCoreLink({ ...coreLinkOptions(t, core), assets });
  t.after(() => link.close());
  const signal = AbortSignal.timeout(5000);
  const description = { ...aircraft, reports: ['setting'], settings: ['pause'] };
  await link.registerAsset('quad', { description, availableCommands: aircraft.commands }, protocolVersion, signal);
  await link.registerAsset('other', { description, availableCommands: aircraft.commands }, protocolVersion, signal);
  const asset = assets.get('quad');
  const other = assets.get('other');
  assert.ok(asset && other);

  const updated = Promise.withResolvers<unknown>();
  link.subscribe('quad', frame => {
    if (frame.kind === 'state' && frame.record.settings.length) updated.resolve(frame.record);
  }, signal);
  const takeoff = { name: 'takeoff' };
  const land = { name: 'land' };
  const operator = core.commandInterface;
  const unrelated = await operator.send('/tasks', { assetId: other.assetId, command: land });
  assert.equal(unrelated.status, 201);
  const first = await operator.send('/tasks', { assetId: asset.assetId, command: takeoff });
  assert.equal(first.status, 201);
  assert.ok(first.body && typeof first.body === 'object' && 'taskId' in first.body && typeof first.body.taskId === 'string');
  const second = await operator.send('/tasks', { assetId: asset.assetId, command: land });
  assert.equal(second.status, 201);
  assert.ok(second.body && typeof second.body === 'object' && 'taskId' in second.body && typeof second.body.taskId === 'string');
  const { taskId: firstId } = first.body;
  const { taskId: secondId } = second.body;
  assert.deepEqual(await link.sink('quad').report('queue', { queue: [firstId] }), []);
  assert.equal((await operator.call('/assets/' + asset.assetId + '/queue', 'PUT', { queue: [secondId, firstId] })).status, 200);
  assert.equal((await operator.send('/tasks/' + firstId + '/cancel', {})).status, 202);
  const setting = { name: 'pause', value: true };
  assert.equal((await operator.send('/assets/' + asset.assetId + '/settings', setting)).status, 202);

  assert.deepEqual(await updated.promise, {
    wantedOrder: [secondId, firstId],
    tasks: [
      { task: { taskId: firstId, command: takeoff, state: 'queued' }, requests: { cancelRequested: true } },
      { task: { taskId: secondId, command: land, state: 'pending' }, requests: {} }
    ],
    settings: [setting]
  });
});

test('writes wait while Core rechecks a still-valid gateway ID', { timeout: 10000 }, async t => {
  const core = await startTestCore(t);
  const other = await startTestCore(t);
  const authorities = getCACertificates();
  setDefaultCACertificates([...authorities, core.cert.toString(), other.cert.toString()]);
  t.after(() => setDefaultCACertificates(authorities));
  const assets = new GatewayAssets();
  const link = await startCoreLink({
    coreUrl: core.url.href, apiKey: core.apiKey, assets, path: join(core.dataDir, 'gateway.state'), retryRegistration: false, event() {}
  });
  t.after(() => link.close());
  await link.registerAsset('sensor', {
    description: { type: 'sensor', commands: [], reports: ['battery'], settings: [] }, availableCommands: []
  },
    protocolVersion, AbortSignal.timeout(5000));
  const originalId = link.gatewayId;
  const asset = assets.get('sensor');
  assert.ok(asset);
  const probing = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const fetch = globalThis.fetch;
  let redirected = false;
  t.mock.method(globalThis, 'fetch', async (input: URL, options: RequestInit) => {
    if (input.pathname === '/gateways/registrations') {
      probing.resolve();
      await release.promise;
    }
    const body: unknown = typeof options.body === 'string' ? JSON.parse(options.body) : undefined;
    if (!redirected && body && typeof body === 'object' && 'percent' in body && body.percent === 10) {
      redirected = true;
      return fetch(new URL(input.pathname, other.url), options);
    }
    return fetch(input, options);
  });
  const sink = link.sink('sensor');
  const send = (percent: number) => sink.report('report', { kind: 'battery', payload: { percent } });
  const first = send(10);
  await probing.promise;
  const queued = send(20);
  release.resolve();
  assert.deepEqual(await Promise.all([first, queued]), [[], []]);
  assert.equal(link.gatewayId, originalId);
  const result = await core.commandInterface.send('/assets/' + asset.assetId);
  assert.partialDeepStrictEqual(result.body, { reports: { battery: { percent: 20 } } });
});

test('registration and availability reply loss preserve the latest hello', { timeout: 10000 }, async t => {
  const core = await startTestCore(t);
  const assets = new GatewayAssets();
  const link = await startCoreLink({ ...coreLinkOptions(t, core), assets });
  t.after(() => link.close());

  const lostReply = new TypeError('connection lost', { cause: new Error('discarded reply') });
  const dropReplies = new Set(['registrations', 'commandAvailability']);
  const fetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (url: URL, options: RequestInit) => {
    const response = await fetch(url, options);
    const route = url.pathname.split('/').at(-1);
    if (route && response.ok && dropReplies.delete(route)) {
      await response.body?.cancel();
      throw lostReply;
    }
    return response;
  });
  const hello = (command: string) => link.registerAsset('quad', {
    description: aircraft, availableCommands: [command]
  }, protocolVersion, AbortSignal.timeout(5000));

  await assert.rejects(hello('takeoff'), error => error === lostReply);
  await hello('land').catch(error => assert.equal(error, lostReply));
  await hello('takeoff');
  assert.equal(dropReplies.size, 0);
  await link.contact('quad', true);

  const events = await core.events(event => event.kind === 'contact');
  assert.equal(events.filter(event => event.type === 'registration').length, 1);
  assert.deepEqual(events.filter(event => event.kind === 'commandAvailability').map(event => event.payload), [
    { availableCommands: ['land'] }, { availableCommands: ['takeoff'] }
  ]);
  const asset = assets.get('quad');
  assert.ok(asset);
  assert.partialDeepStrictEqual((await core.commandInterface.send('/assets/' + asset.assetId)).body, {
    availableCommands: ['takeoff']
  });
});

test('a restarted gateway reports hello availability before it has Task state', { timeout: 10000 }, async t => {
  const core = await startTestCore(t);
  const options = coreLinkOptions(t, core);
  const assets = new GatewayAssets();
  const original = await startCoreLink({ ...options, assets });
  t.after(() => original.close());
  await original.registerAsset('quad', { description: aircraft, availableCommands: ['takeoff'] },
    protocolVersion, AbortSignal.timeout(5000));
  const asset = assets.get('quad');
  assert.ok(asset);
  original.close();

  const restarted = await startCoreLink({ ...options, assets: new GatewayAssets() });
  t.after(() => restarted.close());
  assert.equal(restarted.stateFor('quad'), undefined);
  await restarted.registerAsset('quad', { description: aircraft, availableCommands: ['land'] },
    protocolVersion, AbortSignal.timeout(5000));
  assert.partialDeepStrictEqual((await core.commandInterface.send('/picture')).body, {
    assets: [{ assetId: asset.assetId, availableCommands: ['land'] }]
  });
});

test('the gateway and Core give the same verdict for every Asset report kind', { timeout: 30000 }, async t => {
  const core = await startTestCore(t);
  const diagnostics: string[] = [];
  const link = await startCoreLink({ ...coreLinkOptions(t, core), assets: new GatewayAssets(),
    diagnostic: message => diagnostics.push(message) });
  t.after(() => link.close());
  const coreGateway = await core.registerGateway();
  const valid: Record<string, unknown> = {
    position: { latitude: 42, longitude: -73, altitude: 10, heading: 0 },
    battery: { percent: 50 },
    setting: { name: 'pause', value: true },
    observation: pointObservation,
    camera: { bearing: 80, elevation: -50, fovX: 64, fovY: 42 }
  };
  assert.deepEqual(new Set(Object.keys(valid)), new Set(reportKinds));
  const coreVerdict = ({ status, body }: { status: number | undefined; body: unknown }) => {
    if (status !== undefined && status < 300) return [];
    assert.ok(isRecord(body) && typeof body.error === 'string');
    return Array.isArray(body.reasons) ? body.reasons.map(String) : [body.error];
  };
  let identity = 0;
  for (const kind of reportKinds) {
    for (const [declared, payload] of [[true, valid[kind]], [false, valid[kind]], [true, null]] as const) {
      const description = { ...aircraft, reports: declared ? [kind] : [], settings: ['pause'] };
      const name = `${kind} ${declared ? 'declared' : 'undeclared'} ${payload === null ? 'malformed' : 'valid'}`;
      const registered = await coreGateway.register({ description, availableCommands: [] });
      assert.ok(isRecord(registered.body) && typeof registered.body.assetId === 'string');
      const atCore = coreVerdict(await coreGateway.send(`/assets/${registered.body.assetId}/reports/${kind}`, payload));

      const linkIdentity = 'asset-' + identity++;
      assert.ok('assetId' in await link.registerAsset(linkIdentity, { description, availableCommands: [] },
        protocolVersion, AbortSignal.timeout(5000)));
      diagnostics.length = 0;
      const sink = link.sink(linkIdentity);
      const atGateway = kind === 'observation' ? await sink.observe(payload) : await sink.report('report', { kind, payload });
      assert.deepEqual(atGateway, atCore, name);
      // A refusal must come from the gateway itself, before Core sees the report (D391).
      assert.equal(diagnostics.length, atCore.length ? 1 : 0, name);
    }
  }
});
