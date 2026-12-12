import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rename, rm, rmdir, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { protocolVersion } from '@atlas/protocol';
import { pointObservation } from '../core/server/testing/point-observation.ts';
import type { AssetUpdate } from './asset-frames.ts';
import { startCoreLink } from './core-link.ts';
import type { AssetState } from './task-sync.ts';
import { startFakeCore } from './testing/fake-core.ts';

const aircraft = { type: 'quadcopter', commands: ['takeoff', 'land'], reports: ['battery', 'observation'], settings: [] };

async function startHarness(t: TestContext) {
  const core = await startFakeCore(t);
  const directory = await mkdtemp(join(tmpdir(), 'atlas-gateway-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, 'gateway.state');
  return { core, path, async open(options: Partial<Parameters<typeof startCoreLink>[0]> = {}) {
    const link = await startCoreLink({
      coreUrl: core.url.href, apiKey: core.apiKey, path,
      retryRegistration: false, event() {}, ...options
    });
    t.after(() => link.close());
    return link;
  } };
}

function hello(link: Awaited<ReturnType<typeof startCoreLink>>, signal: AbortSignal,
  identity = 'quad', command = 'takeoff', description = aircraft) {
  return link.registerAsset(identity, { description, availableCommands: [command] }, protocolVersion, signal);
}

test('retrying after a lost registration reply gives the Asset its original ID', { timeout: 5000 }, async t => {
  const { core, open } = await startHarness(t);
  const link = await open();
  core.dropReplyAfterAccepting('/registrations');

  await assert.rejects(hello(link, t.signal), /fetch failed/);
  assert.deepEqual(core.assets().map(asset => asset.assetId), ['A1']);
  assert.deepEqual(await hello(link, t.signal), { assetId: 'A1' });
  assert.deepEqual(core.assets().map(asset => asset.assetId), ['A1']);
});

test('a pending registration retry stops before reaching Core if the state cannot be saved', { timeout: 5000 }, async t => {
  const { core, open, path } = await startHarness(t);
  const link = await open();
  core.dropReplyAfterAccepting('/registrations');
  await assert.rejects(hello(link, t.signal), /fetch failed/);

  await rename(path, path + '.saved');
  await mkdir(path);
  await assert.rejects(hello(link, t.signal), /EISDIR/);
  assert.equal(core.requests().filter(({ path }) => path === '/registrations').length, 1);

  await rmdir(path);
  await rename(path + '.saved', path);
  assert.deepEqual(await hello(link, t.signal), { assetId: 'A1' });
});

test('a gateway restarting in the same Run must save state before clearing contact', { timeout: 5000 }, async t => {
  const { core, open, path } = await startHarness(t);
  const original = await open();
  assert.deepEqual(await hello(original, t.signal), { assetId: 'A1' });
  await original.contact('quad', true);
  original.close();

  const recheck = core.holdNext('/gateways/registrations');
  const restarted = open();
  assert.equal((await recheck.arrived).gatewayId, original.gatewayId);
  await rename(path, path + '.saved');
  await mkdir(path);
  const failed = assert.rejects(restarted, /EISDIR/);
  recheck.release();
  await failed;
  assert.deepEqual(core.writes().filter(({ path }) => path === '/assets/A1/reports/contact').map(({ body }) => body),
    [{ inContact: true }]);

  await rmdir(path);
  await rename(path + '.saved', path);
  const recovered = await open();
  assert.equal(recovered.gatewayId, original.gatewayId);
  assert.equal(core.assets()[0]?.inContact, false);
});

test('a lost Command availability reply preserves the latest hello', { timeout: 5000 }, async t => {
  const { core, open } = await startHarness(t);
  const link = await open();
  assert.deepEqual(await hello(link, t.signal), { assetId: 'A1' });

  const lost = core.dropReplyAfterAccepting('/assets/A1/reports/commandAvailability');
  assert.deepEqual(await hello(link, t.signal, 'quad', 'land'), { assetId: 'A1' });
  await lost;
  assert.deepEqual(await hello(link, t.signal), { assetId: 'A1' });
  await link.contact('quad', true);

  assert.deepEqual(core.assets().map(({ assetId, availableCommands, inContact }) =>
    ({ assetId, availableCommands, inContact })), [{ assetId: 'A1', availableCommands: ['takeoff'], inContact: true }]);
  assert.deepEqual(core.writes().filter(({ path }) => path.endsWith('/commandAvailability')).map(({ body }) => body),
    [{ availableCommands: ['land'] }, { availableCommands: ['takeoff'] }]);
});

test('a lost registration reply survives restart and accepts the latest Command availability', { timeout: 5000 }, async t => {
  const { core, open } = await startHarness(t);
  const original = await open();
  core.dropReplyAfterAccepting('/registrations');
  await assert.rejects(hello(original, t.signal), /fetch failed/);
  original.close();

  const resumed = await open();
  const changed = { ...aircraft, reports: ['battery'] };
  await assert.rejects(hello(resumed, t.signal, 'quad', 'land', changed), /Asset description changed/);
  assert.deepEqual(await hello(resumed, t.signal, 'quad', 'land'), { assetId: 'A1' });
  assert.deepEqual(core.assets().map(({ assetId, availableCommands }) => ({ assetId, availableCommands })),
    [{ assetId: 'A1', availableCommands: ['land'] }]);
});

test('a failed registration attempt save still lets the Asset register with a corrected description', { timeout: 5000 }, async t => {
  const { core, open, path } = await startHarness(t);
  const link = await open();
  await unlink(path);
  await mkdir(path);
  await assert.rejects(hello(link, t.signal), /EISDIR/);
  assert.deepEqual(core.assets(), []);
  await rmdir(path);
  const corrected = { ...aircraft, commands: ['land'] };
  assert.deepEqual(await hello(link, t.signal, 'quad', 'land', corrected), { assetId: 'A1' });
  assert.deepEqual(core.assets().map(({ description }) => description), [corrected]);
});

function reportBattery(link: Awaited<ReturnType<typeof startCoreLink>>, percent: number) {
  return link.sink('quad').report('report', { kind: 'battery', payload: { percent } });
}

test('writes wait while Core rechecks a still-valid Gateway ID', { timeout: 5000 }, async t => {
  const { core, open } = await startHarness(t);
  const link = await open();
  assert.deepEqual(await hello(link, t.signal), { assetId: 'A1' });
  const gatewayId = link.gatewayId;
  const battery = '/assets/A1/reports/battery';
  const probe = core.holdNext('/gateways/registrations');
  core.replyOnce(battery, { status: 404, body: { error: 'Unknown gateway' } });

  const first = reportBattery(link, 10);
  const recheck = await probe.arrived;
  const second = reportBattery(link, 20);
  assert.equal(recheck.gatewayId, gatewayId);
  probe.release();
  assert.deepEqual(await Promise.all([first, second]), [[], []]);
  await link.contact('quad', true);

  assert.equal(link.gatewayId, gatewayId);
  assert.deepEqual((await probe.requestsBeforeReply).filter(({ path }) => path === battery).map(({ body }) => body),
    [{ percent: 10 }]);
  assert.deepEqual(core.requests().filter(({ path }) => path === battery).map(({ body }) => body),
    [{ percent: 10 }, { percent: 10 }, { percent: 20 }]);
  assert.deepEqual(core.writes().filter(({ path }) => path === battery).map(({ body }) => body),
    [{ percent: 10 }, { percent: 20 }]);
});

test('a Core report refusal returns its reasons to the Asset', { timeout: 5000 }, async t => {
  const { core, open } = await startHarness(t);
  const link = await open();
  assert.deepEqual(await hello(link, t.signal), { assetId: 'A1' });
  core.replyOnce('/assets/A1/reports/battery', { status: 404, body: { reasons: ['Battery report refused'] } });
  assert.deepEqual(await reportBattery(link, 50), ['Battery report refused']);
  assert.deepEqual(await reportBattery(link, 60), []);
});

test('Run recovery retries one availability correction before delivering newer queued reports', { timeout: 10000 }, async t => {
  const { core, open } = await startHarness(t);
  const link = await open();
  assert.deepEqual(await hello(link, t.signal), { assetId: 'A1' });
  await link.contact('quad', true);

  // The registration retry reuses the original takeoff payload after the Asset reports land.
  const registration = core.holdNext('/registrations');
  core.dropReplyAfterAccepting('/registrations');
  const path = '/assets/A2/reports/commandAvailability';
  const correction = core.dropReplyAfterAccepting(path);
  core.startRun();
  await registration.arrived;
  const battery = reportBattery(link, 70);
  const sink = link.sink('quad');
  const land = { availableCommands: ['land'] };
  const takeoff = { availableCommands: ['takeoff'] };
  const changed = sink.report('report', { kind: 'commandAvailability', payload: land });
  registration.release();
  await correction;
  const newest = sink.report('report', { kind: 'commandAvailability', payload: takeoff });
  assert.deepEqual(await Promise.all([battery, changed, newest]), [[], [], []]);
  await link.contact('quad', true);

  const attempts = core.requests().filter(request => request.path === path);
  assert.ok(attempts[0]?.key);
  assert.deepEqual(attempts[1], attempts[0]);
  assert.deepEqual(core.writes().filter(write => !write.path.endsWith('/contact'))
    .map(write => [write.path, write.body]), [
    [path, land], ['/assets/A2/reports/battery', { percent: 70 }], [path, land], [path, takeoff]
  ]);
  assert.deepEqual(core.assets()[0]?.availableCommands, takeoff.availableCommands);
});

test('writes received during Run recovery use the fresh Asset ID', { timeout: 5000 }, async t => {
  const { core, open } = await startHarness(t);
  const link = await open();
  assert.deepEqual(await hello(link, t.signal), { assetId: 'A1' });
  await link.contact('quad', true);
  const sink = link.sink('quad');
  assert.deepEqual(await sink.report('report', {
    kind: 'commandAvailability', payload: { availableCommands: ['land'] }
  }), []);
  const observation = { ...pointObservation, threadId: 'A1.1', observedAt: '2026-12-04T00:00:00.000Z' };
  assert.deepEqual(await sink.observe(observation), []);

  const oldReply = core.holdNext('/assets/A1/reports/battery', 'after');
  const oldWrite = assert.rejects(reportBattery(link, 17), /Core run changed/);
  await oldReply.arrived;
  assert.deepEqual(core.assets()[0]?.reports.battery, { percent: 17 });
  const oldQueued = assert.rejects(reportBattery(link, 29), /Core run changed/);
  const registration = core.holdNext('/registrations');
  const restoredContact = core.holdNext('/assets/A2/reports/contact', 'after');
  const welcome = nextWelcome(link, 'quad', t.signal);
  core.startRun();
  await registration.arrived;
  await Promise.all([oldWrite, oldQueued]);
  oldReply.release();

  const queuedObservation = { ...observation, observedAt: '2026-12-05T00:00:00.000Z' };
  const queued = [reportBattery(link, 81), sink.observe(queuedObservation)];
  registration.release();
  const update = await welcome;
  const queuedResults = await Promise.all(queued);
  await restoredContact.arrived;
  restoredContact.release();
  const continued = { ...observation, observedAt: '2026-12-06T00:00:00.000Z' };
  const observationResult = await sink.observe(continued);
  const batteryResult = await reportBattery(link, 65);

  assert.deepEqual(update, { kind: 'welcome', record: { assetId: 'A2' } });
  assert.deepEqual(queuedResults, [[], []]);
  assert.deepEqual(observationResult, []);
  assert.deepEqual(batteryResult, []);

  assert.deepEqual(core.assets().map(({ assetId, availableCommands, inContact }) =>
    ({ assetId, availableCommands, inContact })), [{ assetId: 'A2', availableCommands: ['land'], inContact: true }]);
  assert.deepEqual(core.writes().filter(({ gatewayId, path }) =>
    gatewayId === link.gatewayId && !path.endsWith('/contact')).map(({ path, body }) => ({ path, body })), [
    { path: '/assets/A2/reports/battery', body: { percent: 81 } },
    { path: '/assets/A2/reports/observation', body: queuedObservation },
    { path: '/assets/A2/reports/observation', body: continued },
    { path: '/assets/A2/reports/battery', body: { percent: 65 } }
  ]);
});

function nextWelcome(link: Awaited<ReturnType<typeof startCoreLink>>, identity: string, signal: AbortSignal) {
  const welcome = Promise.withResolvers<AssetUpdate>();
  link.subscribe(identity, update => {
    if (update.kind === 'welcome') welcome.resolve(update);
  }, signal);
  return welcome.promise;
}

test('a new Run welcomes connected Assets and forgets disconnected ones until they return', { timeout: 5000 }, async t => {
  const { core, open } = await startHarness(t);
  const link = await open();
  assert.deepEqual(await hello(link, t.signal), { assetId: 'A1' });
  assert.deepEqual(await hello(link, t.signal, 'spare'), { assetId: 'A2' });
  await link.contact('quad', true);
  await link.contact('spare', false);
  const welcome = nextWelcome(link, 'quad', t.signal);

  const restored = core.holdNext('/assets/A3/reports/contact', 'after');
  core.startRun();
  assert.deepEqual(await welcome, { kind: 'welcome', record: { assetId: 'A3' } });
  await restored.arrived;
  restored.release();
  assert.deepEqual(await reportBattery(link, 50), []);
  assert.deepEqual(core.assets().map(({ assetId, inContact }) => ({ assetId, inContact })),
    [{ assetId: 'A3', inContact: true }]);
  assert.equal(link.stateFor('spare'), undefined);

  const returning = { ...aircraft, reports: ['battery'] };
  assert.deepEqual(await hello(link, t.signal, 'spare', 'takeoff', returning), { assetId: 'A4' });
  assert.deepEqual(core.assets().map(({ assetId, description }) => ({ assetId, description })),
    [{ assetId: 'A3', description: aircraft }, { assetId: 'A4', description: returning }]);
});

for (const frameKind of ['taskState', 'report']) {
  test(`HTTP detects a new Run from a ${frameKind} frame while the Picture stream is offline`, { timeout: 5000 }, async t => {
    const { core, open } = await startHarness(t);
    const disconnected = Promise.withResolvers<void>();
    const link = await open({ event(message) {
      if (message === 'Core disconnected') disconnected.resolve();
    } });
    assert.deepEqual(await hello(link, t.signal), { assetId: 'A1' });
    await link.contact('quad', true);
    const welcome = nextWelcome(link, 'quad', t.signal);

    core.setPictureAvailable(false);
    await disconnected.promise;
    core.startRun();
    const restore = core.holdNext('/registrations');
    const contact = core.holdNext('/assets/A2/reports/contact', 'after');
    const sink = link.sink('quad');
    const stale = frameKind === 'taskState'
      ? sink.report('taskState', { taskId: 'T999', state: 'done' })
      : reportBattery(link, 81);
    const rejected = assert.rejects(stale, /Core run changed/);
    await restore.arrived;
    await rejected;
    restore.release();
    assert.deepEqual(await welcome, { kind: 'welcome', record: { assetId: 'A2' } });
    assert.equal(link.connected, false);
    await contact.arrived;
    contact.release();
    assert.deepEqual(await reportBattery(link, 65), []);
    assert.deepEqual(core.assets().map(({ assetId, inContact, reports }) => ({ assetId, inContact, reports })),
      [{ assetId: 'A2', inContact: true, reports: { battery: { percent: 65 } } }]);
    assert.deepEqual(core.writes().filter(({ gatewayId, path }) =>
      gatewayId === link.gatewayId && !path.endsWith('/contact')).map(({ path, body }) => ({ path, body })),
    [{ path: '/assets/A2/reports/battery', body: { percent: 65 } }]);
  });
}

test('Task delivery resumes after a silent Picture stream disconnect', { timeout: 5000 }, async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { core, open } = await startHarness(t);
  const disconnected = Promise.withResolvers<void>();
  const link = await open({ event(message) {
    if (message === 'Core disconnected') disconnected.resolve();
  } });
  assert.deepEqual(await hello(link, t.signal), { assetId: 'A1' });
  const before = Promise.withResolvers<AssetState>();
  const after = Promise.withResolvers<AssetState>();
  link.subscribe('quad', update => {
    if (update.kind !== 'state') return;
    if (update.record.wantedOrder.includes('T2')) after.resolve(update.record);
    else if (update.record.wantedOrder.includes('T1')) before.resolve(update.record);
  }, t.signal);
  const task = { taskId: 'T1', assetId: 'A1', state: 'pending', command: { name: 'land' } } as const;
  core.setTasks([{ task, requests: {} }]);
  assert.deepEqual((await before.promise).wantedOrder, ['T1']);

  const unansweredPing = core.silencePicture();
  const nextTask = { ...task, taskId: 'T2' };
  core.setTasks([{ task, requests: {} }, { task: nextTask, requests: {} }]);
  assert.deepEqual(await reportBattery(link, 50), []);
  assert.equal(link.connected, true);
  assert.deepEqual(link.stateFor('quad')?.wantedOrder, ['T1']);
  t.mock.timers.tick(5000);
  await unansweredPing;
  t.mock.timers.tick(5000);
  await disconnected.promise;

  assert.deepEqual(await after.promise, {
    wantedOrder: ['T1', 'T2'], settings: [],
    tasks: [
      { task: { taskId: 'T1', state: 'pending', command: { name: 'land' } }, requests: {} },
      { task: { taskId: 'T2', state: 'pending', command: { name: 'land' } }, requests: {} }
    ]
  });
  assert.equal(link.connected, true);
});

test('queued reports wait through Core unavailability and replay in order', { timeout: 5000 }, async t => {
  const { core, open } = await startHarness(t);
  const link = await open();
  assert.deepEqual(await hello(link, t.signal), { assetId: 'A1' });

  core.setAvailable(false);
  const battery = '/assets/A1/reports/battery';
  const offline = core.holdNext(battery, 'after');
  const first = reportBattery(link, 10);
  await offline.arrived;
  const retry = core.holdNext(battery, 'after');
  const second = reportBattery(link, 20);
  offline.release();
  await retry.arrived;
  core.setAvailable(true);
  retry.release();
  assert.deepEqual(await Promise.all([first, second]), [[], []]);
  assert.deepEqual((await retry.requestsBeforeReply).filter(({ path }) => path === battery).map(({ body }) => body),
    [{ percent: 10 }, { percent: 10 }]);
  assert.deepEqual(core.requests().filter(({ path }) => path === battery).map(({ body }) => body),
    [{ percent: 10 }, { percent: 10 }, { percent: 10 }, { percent: 20 }]);
  assert.deepEqual(core.writes().map(({ body }) => body), [{ percent: 10 }, { percent: 20 }]);
});

test('a stalled contact 404 retries with the original key before the next write', { timeout: 20000 }, async t => {
  const { core, open } = await startHarness(t);
  const link = await open();
  await hello(link, t.signal);
  const contact = '/assets/A1/reports/contact';
  const battery = '/assets/A1/reports/battery';
  const stalled = core.holdNext(contact, 'body');
  core.replyOnce(contact, { status: 404, body: { error: 'Not found' } });

  const first = link.contact('quad', true);
  const request = await stalled.arrived;
  assert.deepEqual(await Promise.all([first, reportBattery(link, 50)]), [undefined, []]);
  stalled.release();

  assert.ok(request.key);
  assert.deepEqual(core.requests().filter(({ path }) => path === contact || path === battery).map(({ path }) => path),
    [contact, contact, battery]);
  assert.deepEqual(core.writes().map(({ path, body }) => [path, body]),
    [[contact, { inContact: true }], [battery, { percent: 50 }]]);
  assert.equal(core.writes()[0].key, request.key);
});

test('a stalled Task lookup 404 retries before the Task report and the next write', { timeout: 20000 }, async t => {
  const { core, open } = await startHarness(t);
  const link = await open();
  await hello(link, t.signal);
  const lookup = '/tasks/T1';
  const report = lookup + '/reports';
  const battery = '/assets/A1/reports/battery';
  const stalled = core.holdNext(lookup, 'body');

  const first = link.sink('quad').report('taskState', { taskId: 'T1', state: 'done' });
  await stalled.arrived;
  core.replyOnce(lookup, { status: 200, body: { task: { assetId: 'A1' } } });
  core.replyOnce(report, { status: 200, body: {} });
  assert.deepEqual(await Promise.all([first, reportBattery(link, 50)]), [[], []]);
  stalled.release();

  assert.deepEqual(core.requests().filter(({ path }) => [lookup, report, battery].includes(path)).map(({ path, body }) =>
    [path, body]), [[lookup, undefined], [lookup, undefined], [report, { state: 'done' }], [battery, { percent: 50 }]]);
});

test('a second restart during Asset restoration backs off before registering again', { timeout: 6000 }, async t => {
  const { core, open } = await startHarness(t);
  const events: string[] = [];
  const link = await open({ event: message => events.push(message) });
  await hello(link, t.signal);
  await link.contact('quad', true);
  const restoring = core.holdNext('/registrations');
  const welcome = nextWelcome(link, 'quad', t.signal);
  core.startRun();
  await restoring.arrived;
  core.startRun();
  const retry = core.holdNext('/gateways/registrations');
  restoring.release();
  await retry.arrived;
  const warned = events.includes('Core registration failed, retrying');
  const contact = core.holdNext('/assets/A2/reports/contact', 'after');
  retry.release();
  await welcome;
  await contact.arrived;
  contact.release();
  assert.deepEqual(await reportBattery(link, 50), []);
  assert.ok(warned, 'a rejected restore must enter registration backoff');
});
