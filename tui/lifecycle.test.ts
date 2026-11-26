import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { setTimeout } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { protocolVersion } from '@atlas/protocol';
import { startTestCore } from '../core/test/harness.ts';
import { Installation } from './lifecycle.ts';

test('Core serves authenticated HTTPS from Compose and stops on request', async t => {
  try {
    execFileSync('docker', ['info'], { stdio: 'ignore' });
    execFileSync('docker', ['compose', 'version'], { stdio: 'ignore' });
  } catch { return t.skip('Requires a reachable Docker daemon and Docker Compose v2'); }
  const dir = mkdtempSync(join(tmpdir(), 'atlas-tui-'));
  const atlas = new Installation(dir, 0);
  t.after(() => { try { atlas.down(); } finally { rmSync(dir, { recursive: true, force: true }); } });
  atlas.install();
  atlas.start();
  const url = atlas.url();
  const key = readFileSync(join(dir, 'bootstrap.key'), 'utf8');
  const result = execFileSync('curl', ['--silent', '--show-error', '--fail', '--retry', '10',
    '--retry-connrefused', '--cacert', join(dir, 'cert.pem'), '-H', 'Authorization: Bearer ' + key,
    '-H', 'atlas-protocol-version: ' + protocolVersion, '-H', 'atlas-asset-protocol-version: ' + protocolVersion,
    '-d', JSON.stringify({ description: { reports: [], commands: [], settings: [] } }), url + '/registrations']);
  assert.equal(typeof JSON.parse(result.toString()).assetId, 'string');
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
    input: 'FROM ' + base + '\nCMD ' + JSON.stringify(['node', '--input-type=module', '-e', program]) });
  t.after(() => execFileSync('docker', ['image', 'rm', fixture]));
  atlas.installPlugin('sensor', fixture);
  const runs = join(dir, 'data/runs');
  const log = join(runs, readdirSync(runs)[0], 'events.jsonl');
  for (const action of ['observe', 'observe-$region']) {
    atlas.setPluginSettings('sensor', { action });
    atlas.startPlugin('sensor');
    for (let i = 0; i < 50 && !readFileSync(log, 'utf8').includes(action); i++) await setTimeout(100);
    assert.ok(readFileSync(log, 'utf8').includes(JSON.stringify([action])));
    atlas.stopPlugin('sensor');
  }
  atlas.setCoreTimeout(500);
  atlas.update();
  assert.equal(readdirSync(runs).length, 2);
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
    const result = await core.gateway().register({ description: { reports: [], commands: [], settings: [] } });
    assert.equal(result.status, 201);
    await setTimeout(100);
    const picture = await core.commandInterface.send('/picture');
    assert.partialDeepStrictEqual(picture.body, { gateways: [{ inContact: expected }] });
    await core.close();
  }
});
