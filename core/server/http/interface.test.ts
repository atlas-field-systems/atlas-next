import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:https';
import { join } from 'node:path';
import test from 'node:test';
import { tmpdir } from 'node:os';
import { startCore } from '../index.ts';
import { protocolVersion } from '@atlas/protocol';

test('Core serves the built interface and preserves API routing', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'atlas-interface-core-'));
  const dist = join(dataDir, 'dist');
  await mkdir(join(dist, 'assets'), { recursive: true });
  await writeFile(join(dist, 'index.html'), '<!doctype html><title>Atlas</title>');
  await writeFile(join(dist, 'assets', 'app.js'), 'console.log("Atlas");');
  const keyFile = join(dataDir, 'key.pem');
  const certFile = join(dataDir, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', '/CN=localhost', '-addext', 'subjectAltName=IP:127.0.0.1',
    '-keyout', keyFile, '-out', certFile], { stdio: 'ignore' });
  const cert = await readFile(certFile);
  const server = await startCore({ dataDir, apiKeys: ['test-key'], host: '127.0.0.1', port: 0,
    interfaceDir: dist, interfaceOrigin: 'https://ui.example.test', tls: { cert, key: await readFile(keyFile) } });
  t.after(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await rm(dataDir, { recursive: true, force: true });
  });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const url = new URL('https://127.0.0.1:' + address.port);
  const call = (path: string, method = 'GET', headers: Record<string, string> = {}) => new Promise<{ status: number | undefined; body: string; headers: Record<string, string | string[] | undefined> }>((resolve, reject) => {
    const req = request(new URL(path, url), { method, ca: cert, headers: { 'atlas-protocol-version': protocolVersion, ...headers } }, res => {
      let body = '';
      res.setEncoding('utf8').on('data', chunk => { body += chunk; }).on('end', () => resolve({ status: res.statusCode, body, headers: res.headers }));
    });
    req.on('error', reject).end();
  });
  assert.equal((await call('/map')).body, '<!doctype html><title>Atlas</title>');
  assert.equal((await call('/login')).body, '<!doctype html><title>Atlas</title>');
  assert.equal((await call('/assets/app.js')).body, 'console.log("Atlas");');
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
