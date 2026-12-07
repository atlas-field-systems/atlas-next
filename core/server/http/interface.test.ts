import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { request } from 'node:https';
import { join } from 'node:path';
import test from 'node:test';
import { createTestDirectory, startTestCore } from '../testing/harness.ts';
import { protocolVersion } from '@atlas/protocol';

test('Core rejects an invalid interface origin and the process exits', async () => {
  const dataDir = await createTestDirectory('atlas-interface-core-');
  const entry = new URL('../index.ts', import.meta.url);
  execFileSync(process.execPath, ['--input-type=module', '--eval', `
    import assert from 'node:assert/strict';
    import { startCore } from ${JSON.stringify(entry.href)};
    await assert.rejects(startCore({
      dataDir: process.argv[1], apiKeys: ['test-key'], tls: {},
      host: '127.0.0.1', port: 0, mapDataSources: false, interfaceOrigin: 'invalid-origin'
    }), { code: 'ERR_INVALID_URL' });
  `, dataDir], { timeout: 5000 });
});

test('Core serves the built interface and preserves API routing', async t => {
  const dataDir = await createTestDirectory('atlas-interface-core-');
  const dist = join(dataDir, 'dist');
  await mkdir(join(dist, 'assets'), { recursive: true });
  await writeFile(join(dist, 'index.html'), '<!doctype html><title>Atlas</title>');
  await writeFile(join(dist, 'assets', 'app.js'), 'console.log("Atlas");');
  const { url, cert } = await startTestCore(t, dataDir, [], undefined, {
    interfaceDir: dist, interfaceOrigin: 'https://ui.example.test'
  });
  const call = (path: string, method = 'GET', headers: Record<string, string> = {}) => new Promise<{ status: number | undefined; body: string; headers: Record<string, string | string[] | undefined> }>((resolve, reject) => {
    const req = request(new URL(path, url), { method, ca: cert, headers: { 'atlas-protocol-version': protocolVersion, ...headers } }, res => {
      let body = '';
      res.setEncoding('utf8').on('data', chunk => { body += chunk; }).on('end', () => resolve({ status: res.statusCode, body, headers: res.headers }));
    });
    req.on('error', reject).end();
  });
  assert.equal((await call('/map')).body, '<!doctype html><title>Atlas</title>');
  assert.equal((await call('/map/style.json')).status, 401);
  assert.equal((await call('/login')).body, '<!doctype html><title>Atlas</title>');
  const asset = await call('/assets/app.js');
  assert.equal(asset.body, 'console.log("Atlas");');
  const head = await call('/assets/app.js', 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(head.body, '');
  assert.equal(head.headers['cache-control'], asset.headers['cache-control']);
  assert.match(String(head.headers['cache-control']), /immutable/);
  assert.equal((await call('/assets/missing.js')).status, 401);
  assert.equal((await call('/picture')).status, 401);
  const preflight = await call('/picture', 'OPTIONS', {
    origin: 'https://ui.example.test', 'access-control-request-method': 'PUT',
    'access-control-request-headers': 'authorization, x-atlas-session'
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers['access-control-allow-origin'], 'https://ui.example.test');
  assert.match(String(preflight.headers['access-control-allow-headers']), /Authorization/);
  assert.match(String(preflight.headers['access-control-allow-methods']), /PUT/);
  const crossOrigin = await call('/picture', 'GET', { origin: 'https://ui.example.test' });
  assert.equal(crossOrigin.status, 401);
  assert.equal(crossOrigin.headers['access-control-allow-origin'], 'https://ui.example.test');
  const untrusted = await call('/picture', 'GET', { origin: 'https://evil.example.test' });
  assert.equal(untrusted.headers['access-control-allow-origin'], undefined);
});
