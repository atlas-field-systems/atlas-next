import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { setTimeout } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { protocolVersion } from '@atlas/protocol';
import { eventLogEntries, startTestCore } from '../server/testing/harness.ts';
import { Installation } from './lifecycle.ts';

test('Core serves authenticated HTTPS from Compose and stops on request', async t => {
  try {
    execFileSync('docker', ['info'], { stdio: 'ignore' });
    execFileSync('docker', ['compose', 'version'], { stdio: 'ignore' });
  } catch (error) {
    if (process.env.CI) throw error;
    return t.skip('Requires a reachable Docker daemon and Docker Compose v2');
  }
  const dir = mkdtempSync(join(tmpdir(), 'atlas-tui-'));
  const atlas = new Installation(dir, 0);
  t.after(() => { try { atlas.down(); } finally { rmSync(dir, { recursive: true, force: true }); } });
  atlas.install();
  const checkout = join(import.meta.dirname, '../..');
  const composeFile = join(dir, 'core.json');
  function useLegacyBuild(context: string) {
    const config: unknown = JSON.parse(readFileSync(composeFile, 'utf8'), (key, value: unknown) =>
      key === 'build' ? { context, dockerfile: 'tui/Dockerfile' } : value);
    writeFileSync(composeFile, JSON.stringify(config));
  }
  atlas.down();
  useLegacyBuild(checkout);
  atlas.start();
  const url = atlas.url();
  const key = readFileSync(join(dir, 'bootstrap.key'), 'utf8');
  const curl = ['--silent', '--show-error', '--fail', '--retry', '10',
    '--retry-connrefused', '--cacert', join(dir, 'cert.pem'), '-H', 'Authorization: Bearer ' + key,
    '-H', 'atlas-protocol-version: ' + protocolVersion];
  const gateway: unknown = JSON.parse(execFileSync('curl', [...curl, '-X', 'POST', url + '/gateways/registrations'], { encoding: 'utf8' }));
  assert.ok(gateway && typeof gateway === 'object' && 'gatewayId' in gateway && typeof gateway.gatewayId === 'string');
  const result = execFileSync('curl', [...curl, '-H', 'Atlas-Gateway-Id: ' + gateway.gatewayId,
    '-H', 'atlas-asset-protocol-version: ' + protocolVersion,
    '-d', JSON.stringify({ description: { type: 'quadcopter', reports: [], commands: [], settings: [] } }), url + '/registrations']);
  const registered: unknown = JSON.parse(result.toString());
  assert.ok(registered && typeof registered === 'object' && 'assetId' in registered && typeof registered.assetId === 'string');
  atlas.setupAdmin('first', 'test-password');
  assert.throws(() => atlas.setupAdmin('second', 'test-password'));
  const fixture = 'atlas-test-plugin-' + randomUUID();
  const program = `
    const response = await fetch(process.env.ATLAS_CORE_URL + '/plugins/registrations', {
      method: 'POST', headers: {authorization: 'Bearer ' + process.env.ATLAS_API_KEY,
        'atlas-protocol-version': ${JSON.stringify(protocolVersion)}},
      body: JSON.stringify({actions: [JSON.parse(process.env.ATLAS_SETTINGS).action]})});
    if (response.status !== 201) throw Error(await response.text());
    process.on('SIGTERM', () => process.exit());
    setInterval(() => {}, 60000);
  `.replaceAll('\n', ' ');
  const base = 'node:24.22.1-bookworm-slim@sha256:55fb5f5a527ea2c5c4a95f963e48ef90aa38c7b346054fdc8ee9957a2b55d205';
  execFileSync('docker', ['build', '-t', fixture, '-'], {
    input: 'FROM ' + base + '\nLABEL atlas.test=' + fixture + '\nCMD ' + JSON.stringify(['node', '--input-type=module', '-e', program]) });
  t.after(() => execFileSync('docker', ['image', 'rm', fixture]));
  atlas.installPlugin('sensor', fixture);
  const runs = join(dir, 'data/runs');
  const cert = readFileSync(join(dir, 'cert.pem'));
  for (const action of ['observe', 'observe-$region']) {
    atlas.setPluginSettings('sensor', { action });
    atlas.startPlugin('sensor');
    await eventLogEntries(new URL(url), cert, key, event =>
      event.type === 'pluginRegistration' && Array.isArray(event.actions) && event.actions.includes(action));
    atlas.stopPlugin('sensor');
  }
  const config: unknown = JSON.parse(readFileSync(join(dir, 'plugin-sensor.json'), 'utf8'));
  const field = (value: unknown, key: string): unknown =>
    value && typeof value === 'object' && key in value ? Object.entries(value).find(([name]) => name === key)?.[1] : undefined;
  const pluginKey = field(field(field(field(config, 'services'), 'plugin-sensor'), 'environment'), 'ATLAS_API_KEY');
  assert.equal(typeof pluginKey, 'string');
  atlas.removePlugin('sensor');
  const status = execFileSync('curl', ['-sS', '-o', '/dev/null', '-w', '%{http_code}',
    '--cacert', join(dir, 'cert.pem'), '-H', 'Authorization: Bearer ' + pluginKey,
    '-H', 'atlas-protocol-version: ' + protocolVersion, url + '/picture'], { encoding: 'utf8' });
  assert.equal(status, '401');
  assert.ok(!readdirSync(dir).includes('plugin-sensor.json'));
  assert.equal(execFileSync('docker', ['ps', '-aq', '--filter', 'ancestor=' + fixture], { encoding: 'utf8' }).trim(), '');
  atlas.setCoreTimeout(500);
  useLegacyBuild(checkout);
  atlas.update();
  assert.equal(readdirSync(runs).length, 2);

  // Keep building from the installation's saved checkout when its old Dockerfile still exists.
  const legacyCheckout = join(dir, 'checkout');
  for (const path of ['package.json', 'package-lock.json', 'core/server', 'core/tui/package.json', 'protocol']) {
    cpSync(join(checkout, path), join(legacyCheckout, path), { recursive: true });
  }
  mkdirSync(join(legacyCheckout, 'tui'));
  cpSync(join(checkout, 'core/server/Dockerfile'), join(legacyCheckout, 'tui/Dockerfile'));
  appendFileSync(join(legacyCheckout, 'tui/Dockerfile'), '\nRUN touch /legacy-checkout\n');
  rmSync(join(legacyCheckout, 'core/server/Dockerfile'));
  useLegacyBuild(legacyCheckout);
  atlas.update();
  execFileSync('docker', ['compose', '-f', composeFile, 'exec', '-T', 'core', 'test', '-f', '/legacy-checkout']);
  assert.equal(readdirSync(runs).length, 3);
  const updatedUrl = atlas.url();
  atlas.stop();
  assert.throws(() => execFileSync('curl', ['-s', '--cacert', join(dir, 'cert.pem'), updatedUrl]));
});

test('Core applies the saved gateway timeout on its next Run', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-settings-'));
  const data = join(dir, 'data');
  mkdirSync(data);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const atlas = new Installation(dir);
  const first = await startTestCore(t, data);
  atlas.setCoreTimeout(30);
  assert.throws(() => atlas.setCoreTimeout(-1));
  for (const expected of [true, false]) {
    const core = expected ? first : await startTestCore(t, data);
    const gateway = await core.registerGateway();
    const result = await gateway.register({ description: { type: 'quadcopter', reports: [], commands: [], settings: [] } });
    assert.equal(result.status, 201);
    await setTimeout(100);
    const picture = await core.commandInterface.send('/picture');
    assert.partialDeepStrictEqual(picture.body, { gateways: [{ inContact: expected }] });
    await core.close();
  }
});

test('Core TUI shows the running mode while edits wait for restart', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-mode-'));
  const data = join(dir, 'data');
  mkdirSync(data);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const atlas = new Installation(dir);
  const closed = await startTestCore(t, data);
  atlas.setCoreOpen(true);
  atlas.setCoreTimeout(300);
  assert.equal(await atlas.runMode(closed.url, closed.cert), 'Closed');
  await closed.close();
  const open = await startTestCore(t, data);
  atlas.setCoreOpen(false);
  assert.equal(await atlas.runMode(open.url, open.cert), 'OPEN');
});
