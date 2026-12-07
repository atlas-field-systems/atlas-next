import { on, once } from 'node:events';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { protocolVersion } from '@atlas/protocol';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import type { OutgoingHttpHeaders } from 'node:http';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { request } from 'node:https';
import { text } from 'node:stream/consumers';
import { after, type TestContext } from 'node:test';
import { startCore } from '../index.ts';
import { isRecord } from '../../../shared/record.ts';

export function setupAdmin(dataDir: string, username: string, password: string) {
  const cli = fileURLToPath(new URL('../admin/setup-admin.ts', import.meta.url));
  execFileSync(process.execPath, [cli, dataDir, username], { input: password + '\n', stdio: 'pipe' });
}

type ReplayEnd = (event: Record<string, unknown>) => boolean;

async function openEventStream(url: URL, cert: Buffer, key: string | null, after?: string, signal?: AbortSignal, gatewayId?: string, stream?: 'picture') {
  const endpoint = new URL('/events', url);
  if (stream) endpoint.searchParams.set('stream', stream);
  if (after !== undefined) endpoint.searchParams.set('after', after);
  const socket = new WebSocket(endpoint, { ca: cert, headers: {
    ...(key === null ? {} : { authorization: 'Bearer ' + key }), 'atlas-protocol-version': protocolVersion,
    ...(gatewayId === undefined ? {} : { 'atlas-gateway-id': gatewayId })
  } });
  const messages = on(socket, 'message', { signal, close: ['close'] });
  try {
    await once(socket, 'open', { signal });
  } catch (error) {
    socket.terminate();
    throw error;
  }
  return { socket, async next() {
    const { value } = await messages.next();
    if (!value) throw new Error('Event stream closed');
    const event = parseJson(String(value[0]));
    if (!isRecord(event)) throw new Error('Invalid event');
    return event;
  } };
}

export async function eventLogEntries(url: URL, cert: Buffer, key: string, until: ReplayEnd, after = '0') {
  const stream = await openEventStream(url, cert, key, after, AbortSignal.timeout(5000));
  const entries: Record<string, unknown>[] = [];
  try {
    for (;;) {
      const event = await stream.next();
      entries.push(event);
      if (until(event)) return entries;
    }
  } finally { stream.socket.terminate(); }
}


export function parseJson(text: string | Buffer): unknown {
  return JSON.parse(String(text));
}

export async function holdJsonPost(t: TestContext, url: URL, { ca, headers, body }: {
  ca: Buffer; headers: OutgoingHttpHeaders; body: unknown;
}) {
  const payload = JSON.stringify(body);
  const req = request(url, { method: 'POST', ca, headers: {
    ...headers, expect: '100-continue', 'content-length': Buffer.byteLength(payload)
  } });
  t.after(() => req.destroy());
  const continued = once(req, 'continue');
  const result = new Promise<{ status: number | undefined; body: unknown }>((resolve, reject) => {
    req.once('error', reject).once('response', response => {
      text(response).then(body => resolve({ status: response.statusCode, body: parseJson(body) })).catch(reject);
    });
  });
  const ready = Promise.race([continued.then(() => true), result.then(() => false)]);
  req.flushHeaders();
  assert.ok(await ready, 'Expected 100 Continue before the final response');
  return { sendBody: () => { req.end(payload); }, result };
}

// Finds a Task's state in an `/assets/:id/tasks` listing.
export function taskState(listing: unknown, taskId: unknown): unknown {
  if (!Array.isArray(listing)) return;
  const entries: unknown[] = listing;
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object' || !('task' in entry)) continue;
    const { task } = entry;
    if (task && typeof task === 'object' && 'taskId' in task && task.taskId === taskId && 'state' in task) return task.state;
  }
}

const temporaryDirs: string[] = [];
after(async () => {
  for (const dir of temporaryDirs) await rm(dir, { recursive: true, force: true });
});

export async function createTestDirectory(prefix: string) {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  temporaryDirs.push(dir);
  return dir;
}

async function retainCoreLogs(t: TestContext, eventLog: string) {
  const destination = process.env.ATLAS_TEST_ARTIFACT_DIR;
  if (!destination || !existsSync(eventLog)) return;
  await mkdir(destination, { recursive: true });
  const dir = await mkdtemp(join(destination, 'core-test-'));
  const file = t.filePath && relative(process.cwd(), t.filePath);
  await writeFile(join(dir, 'manifest.json'), JSON.stringify({ test: t.fullName, file }, null, 2) + '\n');
  await copyFile(eventLog, join(dir, 'events.jsonl'));
  const diagnostic = join(dirname(eventLog), 'diagnostic.log');
  if (existsSync(diagnostic)) await copyFile(diagnostic, join(dir, 'diagnostic.log'));
}

export async function startTestCore(t: TestContext, existingDir?: string, additionalKeys: readonly string[] = [], gatewayContactTimeoutMs?: number,
  options?: Pick<Parameters<typeof startCore>[0], 'interfaceDir' | 'interfaceOrigin' | 'mapDataSources' | 'openEventLog'>) {
  const dataDir = existingDir ?? await createTestDirectory('atlas-');
  const keyFile = join(dataDir, 'key.pem');
  const certFile = join(dataDir, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', '/CN=localhost', '-addext', 'subjectAltName=IP:127.0.0.1',
    '-keyout', keyFile, '-out', certFile], { stdio: 'ignore' });
  const cert = await readFile(certFile);
  const apiKey = 'test-key';
  const server = await startCore({ mapDataSources: false, ...options, gatewayContactTimeoutMs, dataDir, apiKeys: [apiKey, 'command-key', ...additionalKeys], tls: { cert, key: await readFile(keyFile) },
    host: '127.0.0.1', port: 0 });
  const close = () => !server.listening ? Promise.resolve() : new Promise<void>((resolve, reject) =>
    server.close(error => error ? reject(error) : resolve()));
  t.after(async () => {
    await close();
    await retainCoreLogs(t, server.eventLog);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected TCP address');
  const url = new URL('https://127.0.0.1:' + address.port);
  function client(key: string | null = apiKey, { programVersion = protocolVersion, session = '', gatewayId, pluginId }: {
    programVersion?: string; session?: string; gatewayId?: string; pluginId?: string;
  } = {}) {
    function call(path: string, method: string, record?: unknown, assetVersion = protocolVersion, replayKey?: string) {
      return new Promise<{ status: number | undefined; body: unknown }>((resolve, reject) => {
        const req = request(new URL(path, url), { method, ca: cert,
          headers: { ...(replayKey && { 'idempotency-key': replayKey }), ...(key === null ? {} : { authorization: 'Bearer ' + key }),
            ...(gatewayId === undefined ? {} : { 'atlas-gateway-id': gatewayId }),
            ...(pluginId === undefined ? {} : { 'atlas-plugin-id': pluginId }),
            ...(session ? { 'x-atlas-session': session } : {}), 'atlas-protocol-version': programVersion, 'atlas-asset-protocol-version': assetVersion } }, res => {
          let body = '';
          res.setEncoding('utf8').on('data', chunk => { body += chunk; }).on('error', reject);
          res.on('end', () => {
            // A 500 hides its cause from the client; show the run's diagnostic log instead.
            if (res.statusCode === 500) {
              try { console.error(readFileSync(join(dirname(server.eventLog), 'diagnostic.log'), 'utf8').trim().split('\n').slice(-5).join('\n')); }
              catch { /* Continue parsing the response if diagnostics are unavailable. */ }
            }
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
  async function registerGateway(key: string | null = apiKey) {
    const { status, body } = await client(key).call('/gateways/registrations', 'POST');
    assert.equal(status, 201, JSON.stringify(body));
    assert.ok(isRecord(body) && typeof body.gatewayId === 'string');
    const { gatewayId } = body;
    return { key, gatewayId, ...client(key, { gatewayId }) };
  }
  async function liveEvents(t: TestContext, after?: string, { key = apiKey, gatewayId, stream: selection }: { key?: string | null; gatewayId?: string; stream?: 'picture' } = {}) {
    const stream = await openEventStream(url, cert, key, after, undefined, gatewayId, selection);
    t.after(() => stream.socket.terminate());
    return stream;
  }
  return { liveEvents, events: (until: ReplayEnd) => eventLogEntries(url, cert, apiKey, until), close, server, url, cert, dataDir, apiKey,
    client, registerGateway, commandInterface: client('command-key'), eventLog: server.eventLog };
}
