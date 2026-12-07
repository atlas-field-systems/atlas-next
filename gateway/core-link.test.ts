import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { getCACertificates, setDefaultCACertificates } from 'node:tls';
import { join } from 'node:path';
import { startTestCore } from '../core/server/testing/harness.ts';
import { pointObservation } from '../core/server/testing/point-observation.ts';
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
  const link = await startCoreLink({ ...coreLinkOptions(t, core), diagnostic: message => diagnostics.push(message) });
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
  const link = await startCoreLink(coreLinkOptions(t, core));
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
  const link = await startCoreLink(coreLinkOptions(t, core));
  t.after(() => link.close());
  const signal = AbortSignal.timeout(5000);
  const description = { type: 'sensor', commands: [], reports: ['setting'], settings: ['pause'] };
  const asset = await link.registerAsset('sensor-1', { description, availableCommands: [] }, protocolVersion, signal);
  assert.ok('assetId' in asset);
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
  const link = await startCoreLink(coreLinkOptions(t, core));
  t.after(() => link.close());
  const signal = AbortSignal.timeout(5000);
  const description = { ...aircraft, reports: ['setting'], settings: ['pause'] };
  const asset = await link.registerAsset('quad', { description, availableCommands: aircraft.commands }, protocolVersion, signal);
  const other = await link.registerAsset('other', { description, availableCommands: aircraft.commands }, protocolVersion, signal);
  assert.ok('assetId' in asset && 'assetId' in other);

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

test('a restarted gateway logs a changed description and accepts new Command availability before it has Task state', { timeout: 10000 }, async t => {
  const core = await startTestCore(t);
  const options = coreLinkOptions(t, core);
  const original = await startCoreLink(options);
  t.after(() => original.close());
  const asset = await original.registerAsset('quad', { description: aircraft, availableCommands: ['takeoff'] },
    protocolVersion, AbortSignal.timeout(5000));
  assert.ok('assetId' in asset);
  original.close();

  const diagnostics: string[] = [];
  const restarted = await startCoreLink({ ...options, diagnostic: message => diagnostics.push(message) });
  t.after(() => restarted.close());
  assert.equal(restarted.stateFor('quad'), undefined);
  const changed = { ...aircraft, reports: ['battery'] };
  assert.deepEqual(await restarted.registerAsset('quad', { description: changed, availableCommands: ['land'] },
    protocolVersion, t.signal), { reasons: ['Asset description changed'] });
  assert.deepEqual(diagnostics, [`Asset ${asset.assetId} registration refused: Asset description changed`]);
  assert.deepEqual(await restarted.registerAsset('quad', { description: aircraft, availableCommands: ['land'] },
    protocolVersion, t.signal), asset);
  assert.partialDeepStrictEqual((await core.commandInterface.send('/picture')).body, {
    assets: [{ assetId: asset.assetId, availableCommands: ['land'] }]
  });
});

const reportPayloads = {
  position: { latitude: 42, longitude: -73, altitude: 10, heading: 0 },
  battery: { percent: 50 },
  setting: { name: 'pause', value: true },
  observation: pointObservation,
  camera: { bearing: 80, elevation: -50, fovX: 64, fovY: 42 }
};
const accepted = { gateway: [], core: { status: 201, body: {} } };
const undeclared = { gateway: ['Unsupported report kind'], core: { status: 400, body: { error: 'Unsupported report kind' } } };
const malformed = { gateway: ['must be object'], core: { status: 400, body: { error: 'Bad Request', reasons: ['must be object'] } } };
const undeclaredSetting = { gateway: ['Undeclared Asset setting'], core: { status: 400, body: { error: 'Undeclared Asset setting' } } };
const reportCases = [
  { kind: 'position', name: 'declared and valid', reports: ['position'], payload: reportPayloads.position, expected: accepted },
  { kind: 'position', name: 'undeclared and valid', reports: [], payload: reportPayloads.position, expected: undeclared },
  { kind: 'position', name: 'declared and malformed', reports: ['position'], payload: null, expected: malformed },
  { kind: 'position', name: 'undeclared and malformed', reports: [], payload: null, expected: undeclared },
  { kind: 'battery', name: 'declared and valid', reports: ['battery'], payload: reportPayloads.battery, expected: accepted },
  { kind: 'battery', name: 'undeclared and valid', reports: [], payload: reportPayloads.battery, expected: undeclared },
  { kind: 'battery', name: 'declared and malformed', reports: ['battery'], payload: null, expected: malformed },
  { kind: 'setting', name: 'declared and valid', reports: ['setting'], settings: ['pause'], payload: reportPayloads.setting, expected: accepted },
  { kind: 'setting', name: 'undeclared and valid', reports: [], settings: ['pause'], payload: reportPayloads.setting, expected: undeclared },
  { kind: 'setting', name: 'declared and malformed', reports: ['setting'], settings: ['pause'], payload: null, expected: malformed },
  { kind: 'setting', name: 'valid with undeclared name', reports: ['setting'], payload: reportPayloads.setting, expected: undeclaredSetting },
  { kind: 'observation', name: 'declared and valid', reports: ['observation'], payload: reportPayloads.observation, expected: accepted },
  { kind: 'observation', name: 'undeclared and valid', reports: [], payload: reportPayloads.observation, expected: undeclared },
  { kind: 'observation', name: 'declared and malformed', reports: ['observation'], payload: null, expected: malformed },
  { kind: 'camera', name: 'declared and valid', reports: ['camera'], payload: reportPayloads.camera, expected: accepted },
  { kind: 'camera', name: 'undeclared and valid', reports: [], payload: reportPayloads.camera, expected: undeclared },
  { kind: 'camera', name: 'declared and malformed', reports: ['camera'], payload: null, expected: malformed },
];

test('the gateway and Core give the same verdict for every Asset report kind', { timeout: 30000 }, async t => {
  assert.deepEqual(new Set(reportCases.map(({ kind }) => kind)), new Set(reportKinds));
  const core = await startTestCore(t);
  const diagnostics: string[] = [];
  const posts: string[] = [];
  core.server.on('request', ({ method, url }) => {
    if (method === 'POST' && url) posts.push(url);
  });
  const link = await startCoreLink({ ...coreLinkOptions(t, core), diagnostic: message => diagnostics.push(message) });
  t.after(() => link.close());
  const { gatewayId } = link;
  assert.ok(gatewayId);
  const coreGateway = core.client(core.apiKey, { gatewayId });

  for (const { kind, name, reports, settings = [], payload, expected } of reportCases) {
    const identity = `${kind} ${name}`;
    await t.test(identity, async t => {
      const description = { ...aircraft, reports, settings };
      const registration = await link.registerAsset(identity, { description, availableCommands: [] }, protocolVersion, t.signal);
      assert.ok('assetId' in registration);
      const { assetId } = registration;
      const reportPrefix = `/assets/${assetId}/reports/`;
      const reportPath = reportPrefix + kind;
      const contactPath = reportPrefix + 'contact';
      diagnostics.length = 0;
      const sink = link.sink(identity);
      const atGateway = kind === 'observation' ? await sink.observe(payload) : await sink.report('report', { kind, payload });
      assert.deepEqual(atGateway, expected.gateway);

      // Contact follows the report through the gateway's write queue and marks the end of the observed writes.
      await link.contact(identity, true);
      const shouldReachCore = expected.core.status === 201;
      assert.deepEqual(posts.filter(path => path.startsWith(reportPrefix)), shouldReachCore ? [reportPath, contactPath] : [contactPath]);
      const events = await core.events(event => event.assetId === assetId && event.kind === 'contact');
      const reportsAtCore = events.filter(event => event.type === 'report' && event.assetId === assetId && event.kind === kind);
      assert.deepEqual(reportsAtCore.map(event => event.payload), shouldReachCore ? [payload] : []);
      assert.deepEqual(diagnostics, shouldReachCore ? [] : [
        `Asset ${assetId} report ${JSON.stringify(kind)} refused: ${expected.gateway.join(', ')}`
      ]);

      const { status, body } = await coreGateway.send(reportPath, payload);
      assert.equal(status, expected.core.status);
      if (shouldReachCore && kind === 'observation') {
        assert.ok(isRecord(body));
        assert.deepEqual(Object.keys(body), ['observationId']);
        assert.equal(typeof body.observationId, 'string');
      } else {
        assert.deepEqual(body, expected.core.body);
      }
    });
  }
});
