import { get } from 'node:https';
import { protocolVersion } from '@atlas/protocol';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ApiKeys, fingerprint } from '../server/admin/api-keys.ts';

const dockerfile = 'core/server/Dockerfile';

function save(path: string, value: unknown) {
  const temp = path + '.' + randomUUID();
  writeFileSync(temp, JSON.stringify(value), { mode: 0o600 });
  renameSync(temp, path);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Reads the Compose file the TUI wrote for a Plugin, and its service's environment.
function readPlugin(path: string, id: string) {
  const config: unknown = JSON.parse(readFileSync(path, 'utf8'));
  const services = isRecord(config) ? config.services : undefined;
  const service = isRecord(services) ? services[id] : undefined;
  const environment = isRecord(service) ? service.environment : undefined;
  if (!isRecord(environment)) throw new Error('Unreadable Plugin configuration: ' + path);
  return { config, environment };
}

export class Installation {
  readonly dir: string;
  readonly port: number;
  constructor(dir: string, port = 8443) {
    this.dir = resolve(dir);
    this.port = port;
  }
  private compose(args: string[], input?: string) {
    const files = ['core.json', ...readdirSync(this.dir).filter(f => f.startsWith('plugin-') && f.endsWith('.json'))];
    return execFileSync('docker', ['compose', ...files.flatMap(f => ['-f', join(this.dir, f)]), ...args],
      { encoding: 'utf8', input, maxBuffer: 16 * 1024 * 1024 });
  }
  install() {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    mkdirSync(join(this.dir, 'data'), { recursive: true, mode: 0o700 });
    const file = (name: string) => join(this.dir, name);
    if (!existsSync(file('cert.pem'))) execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes',
      '-days', '365', '-subj', '/CN=core', '-addext', 'subjectAltName=DNS:core,DNS:localhost,IP:127.0.0.1',
      '-keyout', file('key.pem'), '-out', file('cert.pem')], { stdio: ['ignore', 'ignore', 'pipe'] });
    if (!existsSync(file('bootstrap.key'))) writeFileSync(file('bootstrap.key'), randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' });
    save(file('core.json'), { name: 'atlas-' + createHash('sha256').update(this.dir).digest('hex').slice(0, 12),
      services: { core: { build: { context: resolve(import.meta.dirname, '../..'), dockerfile },
        healthcheck: { test: ['CMD', 'node', '-e',
          "const s=require('net').connect(8443,'127.0.0.1',()=>s.end());s.on('error',()=>process.exit(1))"],
          interval: '2s', timeout: '3s', retries: 10 },
        user: process.getuid!() + ':' + process.getgid!(), ports: [this.port + ':8443'],
        volumes: [file('data') + ':/data', ...['bootstrap.key', 'key.pem', 'cert.pem'].map(f => file(f) + ':/tls/' + f + ':ro')] } } });
    this.compose(['build', 'core']);
  }
  private migrateCoreDockerfile() {
    const path = join(this.dir, 'core.json');
    const config: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (!isRecord(config) || !isRecord(config.services) || !isRecord(config.services.core)) return;
    const build = config.services.core.build;
    if (!isRecord(build) || build.dockerfile !== 'tui/Dockerfile' || typeof build.context !== 'string') return;
    const context = resolve(this.dir, build.context);
    if (existsSync(join(context, build.dockerfile)) || !existsSync(join(context, dockerfile))) return;
    build.dockerfile = dockerfile;
    save(path, config);
  }
  start() {
    this.migrateCoreDockerfile();
    this.compose(['up', '-d', '--wait', 'core']);
  }
  stop() { this.compose(['stop', 'core']); }
  update() {
    this.migrateCoreDockerfile();
    this.compose(['build', 'core']);
    this.compose(['up', '-d', '--wait', '--force-recreate', 'core']);
  }
  down() { this.compose(['down', '--rmi', 'local']); }
  url() { return 'https://127.0.0.1:' + this.compose(['port', 'core', '8443']).trim().split('\n')[0].split(':').at(-1); }
  setupAdmin(username: string, password: string) {
    this.compose(['exec', '-T', 'core', 'node', 'core/setup-admin.ts', '/data', username], password);
  }
  async runMode(url: URL, ca: Buffer): Promise<string> {
    return new Promise((resolve, reject) => {
      const req = get(new URL('/gateways', url), { ca, headers: { 'atlas-protocol-version': protocolVersion } }, res => {
        res.resume();
        resolve(res.statusCode === 200 ? 'OPEN' : res.statusCode === 401 ? 'Closed' : 'Unknown');
      });
      req.setTimeout(2000, () => req.destroy(new Error('Core timed out')));
      req.on('error', reject);
    });
  }
  async status() {
    if (!existsSync(join(this.dir, 'core.json'))) return 'Uninstalled';
    try { return await this.runMode(new URL(this.url()), readFileSync(join(this.dir, 'cert.pem'))); }
    catch { return 'Unavailable'; }
  }
  private updateSettings(change: { open: boolean } | { gatewayContactTimeoutMs: number }) {
    const path = join(this.dir, 'data/settings.json');
    const settings: unknown = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
    if (!isRecord(settings)) throw new Error('Invalid Core settings');
    save(path, { ...settings, ...change });
  }
  setCoreOpen(open: boolean) { this.updateSettings({ open }); }
  setCoreTimeout(ms: number) {
    if (!Number.isInteger(ms) || ms < 1 || ms > 2147483647) throw new Error('Invalid gateway contact timeout');
    this.updateSettings({ gatewayContactTimeoutMs: ms });
  }
  private plugin(name: string) {
    if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error('Use lowercase letters, digits and hyphens');
    return 'plugin-' + name;
  }
  installPlugin(name: string, image: string) {
    const id = this.plugin(name);
    const path = join(this.dir, id + '.json');
    if (existsSync(path)) throw new Error('Plugin already installed');
    if (!image || image.startsWith('-') || /[\s$]/.test(image)) throw new Error('Invalid image reference');
    try { execFileSync('docker', ['image', 'inspect', image], { stdio: 'ignore' }); }
    catch { execFileSync('docker', ['pull', image]); }
    const keys = new ApiKeys(join(this.dir, 'data'), []);
    try {
      const credential = keys.create(id);
      try {
        save(path, { services: { [id]: { image, environment: { ATLAS_API_KEY: credential.key,
          ATLAS_CORE_URL: 'https://core:8443', NODE_EXTRA_CA_CERTS: '/tls/cert.pem', ATLAS_SETTINGS: '{}' },
          volumes: [join(this.dir, 'cert.pem') + ':/tls/cert.pem:ro'] } } });
      } catch (error) { keys.revoke(credential.id); throw error; }
    } finally { keys.close(); }
  }
  removePlugin(name: string) {
    const id = this.plugin(name);
    const path = join(this.dir, id + '.json');
    const key = readPlugin(path, id).environment.ATLAS_API_KEY;
    if (typeof key !== 'string') throw new Error('Plugin has no API key: ' + path);
    this.compose(['rm', '--stop', '--force', id]);
    const keys = new ApiKeys(join(this.dir, 'data'), []);
    try { keys.revoke(fingerprint(key)); }
    finally { keys.close(); }
    unlinkSync(path);
  }
  setPluginSettings(name: string, settings: unknown) {
    const id = this.plugin(name);
    const path = join(this.dir, id + '.json');
    const { config, environment } = readPlugin(path, id);
    environment.ATLAS_SETTINGS = JSON.stringify(settings).replaceAll('$', '$$$$');
    save(path, config);
  }
  startPlugin(name: string) { this.compose(['up', '-d', this.plugin(name)]); }
  stopPlugin(name: string) { this.compose(['stop', this.plugin(name)]); }
}
