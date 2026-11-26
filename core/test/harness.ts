import { once } from 'node:events';
import { WebSocket } from 'ws';
import { protocolVersion } from '@atlas/protocol';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:https';
import { after, type TestContext } from 'node:test';
import { startCore } from '../index.ts';

export async function eventLogEntries(url: URL, cert: Buffer, key: string, after = '0') {
  const socket = new WebSocket(new URL('/events?after=' + encodeURIComponent(after), url), { ca: cert, headers: {
    authorization: 'Bearer ' + key, 'atlas-protocol-version': protocolVersion
  } });
  const entries: Record<string, unknown>[] = [];
  socket.on('message', data => entries.push(JSON.parse(data.toString())));
  const signal = AbortSignal.timeout(5000);
  try {
    await once(socket, 'open', { signal });
    // Core queues the catch-up frames before it can answer this ping.
    const caughtUp = once(socket, 'pong', { signal });
    socket.ping();
    await caughtUp;
    return entries;
  } finally { socket.terminate(); }
}

const temporaryDirs: string[] = [];
after(async () => {
  for (const dir of temporaryDirs) await rm(dir, { recursive: true, force: true });
});

export async function startTestCore(t: TestContext, existingDir?: string, additionalKeys: readonly string[] = [], gatewayContactTimeoutMs?: number) {
  const dataDir = existingDir ?? await mkdtemp(join(tmpdir(), 'atlas-'));
  if (!existingDir) temporaryDirs.push(dataDir);
  const keyFile = join(dataDir, 'key.pem');
  const certFile = join(dataDir, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', '/CN=localhost', '-addext', 'subjectAltName=IP:127.0.0.1',
    '-keyout', keyFile, '-out', certFile], { stdio: 'ignore' });
  const cert = await readFile(certFile);
  const apiKey = 'test-key';
  const server = await startCore({ gatewayContactTimeoutMs, dataDir, apiKeys: [apiKey, 'command-key', ...additionalKeys], tls: { cert, key: await readFile(keyFile) },
    host: '127.0.0.1', port: 0 });
  const close = () => !server.listening ? Promise.resolve() : new Promise<void>((resolve, reject) =>
    server.close(error => error ? reject(error) : resolve()));
  t.after(close);
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected TCP address');
  const url = new URL('https://127.0.0.1:' + address.port);
  function gateway(key: string | null = apiKey, programVersion = protocolVersion, session = '') {
    function call(path: string, method: string, record?: unknown, assetVersion = protocolVersion) {
      return new Promise<{ status: number | undefined; body: unknown }>((resolve, reject) => {
        const req = request(new URL(path, url), { method, ca: cert,
          headers: { ...(key === null ? {} : { authorization: 'Bearer ' + key }),
            'x-atlas-session': session, 'atlas-protocol-version': programVersion, 'atlas-asset-protocol-version': assetVersion } }, res => {
          let body = '';
          res.setEncoding('utf8').on('data', chunk => { body += chunk; }).on('error', reject);
          res.on('end', () => {
            try { resolve({ status: res.statusCode, body: JSON.parse(body) }); }
            catch (error) { reject(error); }
          });
        });
        req.on('error', reject).end(JSON.stringify(record));
      });
    }
    const send = (path: string, record?: unknown, assetVersion = protocolVersion) =>
      call(path, record === undefined ? 'GET' : 'POST', record, assetVersion);
    return { call, send, register: (record: unknown, assetVersion = protocolVersion) =>
      call('/registrations', 'POST', record, assetVersion) };
  }
  return { events: () => eventLogEntries(url, cert, apiKey), close, url, cert, dataDir, apiKey, gateway, commandInterface: gateway('command-key'), eventLog: server.eventLog };
}
