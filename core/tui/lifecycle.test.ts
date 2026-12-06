import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import fs, { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { promisify } from 'node:util';
import { protocolVersion } from '@atlas/protocol';
import { startCore } from '../server/index.ts';
import { ApiKeys } from '../server/admin/api-keys.ts';
import { createTestDirectory, eventLogEntries, parseJson, setupAdmin, startTestCore } from '../server/testing/harness.ts';
import { Installation } from './lifecycle.ts';
import { isRecord } from '../../shared/record.ts';
import { renameDurable } from '../../shared/atomic-file.ts';

test('Core serves authenticated HTTPS from Compose and stops on request', async t => {
  try {
    execFileSync('docker', ['info'], { stdio: 'ignore' });
    execFileSync('docker', ['compose', 'version'], { stdio: 'ignore' });
  } catch (error) {
    if (process.env.CI) throw error;
    return t.skip('Requires a reachable Docker daemon and Docker Compose v2');
  }
  const root = mkdtempSync(join(tmpdir(), 'atlas-tui-'));
  const dir = join(root, 'field:team-$ATLAS_TEST_DIR');
  const atlas = new Installation(dir, 0);
  t.after(() => { try { atlas.down(); } finally { rmSync(root, { recursive: true, force: true }); } });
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
  assert.equal(await atlas.status(), 'Closed');
  const url = atlas.url();
  const key = readFileSync(join(dir, 'bootstrap.key'), 'utf8');
  const curl = ['--silent', '--show-error', '--fail', '--retry', '10',
    '--retry-connrefused', '--cacert', join(dir, 'cert.pem'), '-H', 'Authorization: Bearer ' + key,
    '-H', 'atlas-protocol-version: ' + protocolVersion];
  const gateway: unknown = JSON.parse(execFileSync('curl', [...curl, '-X', 'POST', url + '/gateways/registrations'], { encoding: 'utf8' }));
  assert.ok(gateway && typeof gateway === 'object' && 'gatewayId' in gateway && typeof gateway.gatewayId === 'string');
  const result = execFileSync('curl', [...curl, '-H', 'Atlas-Gateway-Id: ' + gateway.gatewayId,
    '-H', 'atlas-asset-protocol-version: ' + protocolVersion,
    '-d', JSON.stringify({ description: { type: 'quadcopter', reports: [], commands: [], settings: [] }, availableCommands: [] }), url + '/registrations']);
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
  const legacyCheckout = join(root, 'checkout');
  for (const path of ['package.json', 'package-lock.json', 'tsconfig.json', 'core/server', 'core/tui/package.json',
    'gateway/package.json', 'interface/index.html', 'interface/package.json', 'interface/src', 'interface/testing/fixtures',
    'interface/tsconfig.json', 'interface/vendor', 'interface/vite.config.ts', 'protocol', 'shared']) {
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
  const dir = await createTestDirectory('atlas-settings-');
  const data = join(dir, 'data');
  mkdirSync(data);
  const atlas = new Installation(dir);
  const first = await startTestCore(t, data);
  atlas.setCoreTimeout(30);
  assert.throws(() => atlas.setCoreTimeout(-1));
  for (const expected of [true, false]) {
    const core = expected ? first : await startTestCore(t, data);
    const gateway = await core.registerGateway();
    const result = await gateway.register({ description: { type: 'quadcopter', reports: [], commands: [], settings: [] }, availableCommands: [] });
    assert.equal(result.status, 201);
    await setTimeout(100);
    const picture = await core.commandInterface.send('/picture');
    assert.partialDeepStrictEqual(picture.body, { gateways: [{ inContact: expected }] });
    await core.close();
  }
});

test('Core TUI shows the running mode with a DNS-only external certificate', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-mode-'));
  const data = join(dir, 'data');
  mkdirSync(data);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const atlas = new Installation(dir);
  const certPath = join(dir, 'cert.pem');
  const keyPath = join(dir, 'key.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=core',
    '-addext', 'subjectAltName=DNS:core,DNS:core.example.test', '-out', certPath, '-keyout', keyPath], { stdio: 'ignore' });
  const cert = readFileSync(certPath);
  const key = readFileSync(keyPath);
  async function start() {
    const server = await startCore({ dataDir: data, apiKeys: [], tls: { cert, key }, host: '127.0.0.1', port: 0, mapDataSources: false });
    const close = async () => {
      if (!server.listening) return;
      const closed = once(server, 'close');
      server.close();
      await closed;
    };
    t.after(close);
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    return { close, url: new URL('https://127.0.0.1:' + address.port) };
  }
  const closed = await start();
  atlas.setCoreOpen(true);
  atlas.setCoreTimeout(300);
  assert.equal(await atlas.runMode(closed.url, cert), 'Closed');
  await closed.close();
  const open = await start();
  atlas.setCoreOpen(false);
  assert.equal(await atlas.runMode(open.url, cert), 'OPEN');
  await assert.rejects(atlas.runMode(open.url, Buffer.alloc(0)), { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' });
});

function tuiProcess(dir: string, docker: string) {
  writeFileSync(join(dir, 'docker'), '#!/bin/sh\n' + docker, { mode: 0o700 });
  const run = promisify(execFile);
  const lifecycle = JSON.stringify(new URL('./lifecycle.ts', import.meta.url).href);
  return (home: string, action: string) => run(process.execPath, ['--input-type=module', '-e',
    `import { Installation } from ${lifecycle}; const atlas = new Installation(process.env.ATLAS_HOME); ${action}`], {
    env: { ...process.env, PATH: dir + delimiter + process.env.PATH, ATLAS_HOME: home, ATLAS_TEST_DIR: dir }, timeout: 10000
  });
}

test('Compose reads Core and Plugin mounts literally from ATLAS_HOME', async t => {
  try { execFileSync('docker', ['compose', 'version'], { stdio: 'ignore' }); }
  catch (error) {
    if (process.env.CI) throw error;
    return t.skip('Requires Docker Compose v2');
  }
  const dir = mkdtempSync(join(tmpdir(), 'atlas-mounts-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const home = join(dir, 'field:team-$ATLAS_TEST_DIR');
  const run = tuiProcess(dir, `
if [ "$1:$2" = image:inspect ]; then exit 0; fi
if [ "$1" = compose ]; then
  for arg do case "$arg" in build|up) exit 0 ;; esac; done
fi
exit 1
`);
  await run(home, "atlas.install(); atlas.installPlugin('sensor', 'atlas-test-plugin');");
  const corePath = join(home, 'core.json');
  const pluginPath = join(home, 'plugin-sensor.json');
  function composeServices() {
    const config = parseJson(execFileSync('docker', ['compose', '-f', corePath, '-f', pluginPath, 'config', '--format', 'json'],
      { env: { ...process.env, ATLAS_TEST_DIR: 'expanded' } }));
    assert.ok(isRecord(config) && isRecord(config.services));
    return config.services;
  }
  function mounts(service: unknown) {
    assert.ok(isRecord(service) && Array.isArray(service.volumes));
    return new Set(service.volumes.map((volume: unknown) => {
      assert.ok(isRecord(volume) && volume.type === 'bind' && typeof volume.source === 'string');
      // Compose escapes literal dollars when rendering a model that Compose can read again.
      return [volume.source.replaceAll('$$', () => '$'), volume.target, Boolean(volume.read_only)];
    }));
  }
  const tlsFiles = ['bootstrap.key', 'cert.pem', 'key.pem'];
  const coreMounts = [[join(home, 'data'), '/data', false], ...tlsFiles.map(file => [join(home, file), '/tls/' + file, true])];
  const pluginMounts = [[join(home, 'cert.pem'), '/tls/cert.pem', true]];
  const fresh = composeServices();
  assert.deepEqual(mounts(fresh.core), new Set(coreMounts));
  assert.deepEqual(mounts(fresh['plugin-sensor']), new Set(pluginMounts));

  function savedService(path: string, serviceName: string) {
    const config = parseJson(readFileSync(path));
    assert.ok(isRecord(config) && isRecord(config.services));
    const service = config.services[serviceName];
    assert.ok(isRecord(service));
    return { config, service };
  }
  const fixtures = [
    { path: corePath, id: 'core', legacy: [join(home, 'data') + ':/data',
      ...tlsFiles.map(file => join(home, file) + ':/tls/' + file + ':ro')], custom: './data:/custom:ro' },
    { path: pluginPath, id: 'plugin-sensor', legacy: [join(home, 'cert.pem') + ':/tls/cert.pem:ro'], custom: './data:/custom' }
  ];
  for (const { path, id, legacy, custom } of fixtures) {
    const { config, service } = savedService(path, id);
    service.volumes = [...legacy, custom];
    writeFileSync(path, JSON.stringify(config));
  }
  await run(home, 'atlas.update();');
  const upgraded = composeServices();
  assert.deepEqual(mounts(upgraded.core), new Set([...coreMounts, [join(home, 'data'), '/custom', true]]));
  assert.deepEqual(mounts(upgraded['plugin-sensor']), new Set([...pluginMounts, [join(home, 'data'), '/custom', false]]));
  for (const { path, id, custom } of fixtures) {
    const { service } = savedService(path, id);
    assert.ok(Array.isArray(service.volumes));
    assert.equal(service.volumes.at(-1), custom);
    for (const volume of service.volumes.slice(0, -1)) {
      assert.partialDeepStrictEqual(volume, { bind: { create_host_path: false } });
    }
  }
});

test('Failed Plugin installation leaves no key and keeps other manifests', async t => {
  for (const scenario of ['collision', 'busy commit', 'busy commit after replacement', 'busy commit during settings edit']) {
    await t.test(scenario, t => {
      const dir = mkdtempSync(join(tmpdir(), 'atlas-plugin-rollback-'));
      const data = join(dir, 'data');
      mkdirSync(data);
      const manifest = join(dir, 'plugin-sensor.json');
      const replacement = '{}';
      const keys = new ApiKeys(data, []);
      const lock = new DatabaseSync(join(data, 'api-keys.sqlite'));
      const originalPath = process.env.PATH;
      writeFileSync(join(dir, 'docker'), '#!/bin/sh\n[ "$1:$2" = image:inspect ]\n', { mode: 0o700 });
      process.env.PATH = [dir, originalPath].join(delimiter);

      const link = fs.linkSync;
      const interceptLink: typeof link = (source, destination) => {
        if (scenario === 'collision') {
          writeFileSync(destination, replacement, { flag: 'wx' });
          // A competing writer takes the lock if the key insert has already committed.
          try { lock.exec('BEGIN IMMEDIATE'); }
          catch (error) { assert.ok(isRecord(error) && error.errcode === 5); }
          link(source, destination);
        } else {
          link(source, destination);
          if (scenario === 'busy commit after replacement') {
            const edited = manifest + '.edited';
            writeFileSync(edited, replacement);
            renameDurable(edited, manifest);
          }
          if (scenario === 'busy commit during settings edit') {
            assert.throws(() => new Installation(dir).setPluginSettings('sensor', { changed: true }), /Plugin key is not active/);
          }
          lock.exec('BEGIN; SELECT id FROM issued');
        }
      };
      const published = t.mock.method(fs, 'linkSync', interceptLink);
      syncBuiltinESMExports();
      t.after(() => {
        published.mock.restore();
        syncBuiltinESMExports();
        if (originalPath === undefined) delete process.env.PATH;
        else process.env.PATH = originalPath;
        lock.close();
        keys.close();
        rmSync(dir, { recursive: true, force: true });
      });
      assert.throws(() => new Installation(dir).installPlugin('sensor', 'atlas-test-plugin'), error => {
        if (lock.isTransaction) lock.exec('ROLLBACK');
        assert.deepEqual(keys.list(), []);
        assert.match(String(error), scenario === 'collision' ? /Plugin already installed/ : /database is locked/);
        return true;
      });
      assert.equal(published.mock.callCount(), 1);
      const keepReplacement = scenario === 'collision' || scenario === 'busy commit after replacement';
      const manifests = readdirSync(dir).filter(file => file.startsWith('plugin-'));
      assert.deepEqual(manifests, keepReplacement ? ['plugin-sensor.json'] : []);
      if (keepReplacement) assert.equal(readFileSync(manifest, 'utf8'), replacement);
    });
  }
});

test('Concurrent installation of one Plugin leaves only the published credential', async t => {
  const dir = await createTestDirectory('atlas-plugin-race-');
  const data = join(dir, 'data');
  mkdirSync(data);
  const run = tuiProcess(dir, `
if [ "$1:$2" = image:inspect ]; then
  touch "$ATLAS_TEST_DIR/inspect-$$"
  for attempt in $(seq 100); do
    set -- "$ATLAS_TEST_DIR"/inspect-*
    [ "$#" -eq 2 ] && exit 0
    sleep 0.05
  done
fi
if [ "$1" = compose ]; then
  for arg do [ "$arg" = rm ] && exit 0; done
fi
exit 1
`);
  const core = await startTestCore(t, data);
  setupAdmin(data, 'root', 'password');
  const { status, body } = await core.commandInterface.send('/login', { username: 'root', password: 'password' });
  assert.equal(status, 200);
  assert.ok(isRecord(body) && typeof body.session === 'string');
  const admin = core.client('command-key', { session: body.session });
  const initial = await admin.send('/admin/api-keys');
  assert.equal(initial.status, 200);
  const install = () => run(dir, "atlas.installPlugin('sensor', 'atlas-test-plugin');");
  const outcomes = await Promise.allSettled([install(), install()]);
  const manifest = join(dir, 'plugin-sensor.json');
  const config = parseJson(readFileSync(manifest));
  assert.ok(isRecord(config) && isRecord(config.services));
  const service = config.services['plugin-sensor'];
  assert.ok(isRecord(service) && isRecord(service.environment) && typeof service.environment.ATLAS_API_KEY === 'string');
  const credential = core.client(service.environment.ATLAS_API_KEY);
  assert.equal(statSync(manifest).mode & 0o777, 0o600);
  assert.equal((await credential.send('/picture')).status, 200);
  await run(dir, "atlas.removePlugin('sensor');");
  assert.equal((await credential.send('/picture')).status, 401);
  assert.deepEqual(await admin.send('/admin/api-keys'), initial);
  assert.deepEqual(readdirSync(dir).filter(file => file.startsWith('plugin-')), []);
  assert.equal(outcomes.filter(outcome => outcome.status === 'fulfilled').length, 1);
  const loser = outcomes.find(outcome => outcome.status === 'rejected');
  assert.match(String(loser?.reason), /Plugin already installed/);
});
