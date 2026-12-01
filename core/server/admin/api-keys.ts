import { createHash, randomBytes } from 'node:crypto';
import { closeSync, openSync, watch } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Accounts } from './accounts.ts';
import type { Route } from '../http/routing.ts';

const fingerprint = (key: string) => createHash('sha256').update(key).digest('hex');

export class ApiKeys {
  private readonly dataDir: string;
  private db: DatabaseSync;

  constructor(dataDir: string, configured: readonly string[]) {
    this.dataDir = dataDir;
    const path = join(dataDir, 'api-keys.sqlite');
    closeSync(openSync(path, 'a', 0o600));
    this.db = new DatabaseSync(path, { timeout: 1000 });
    this.db.exec(`CREATE TABLE IF NOT EXISTS issued (id TEXT PRIMARY KEY, name TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS revoked_config (id TEXT PRIMARY KEY);
      CREATE TEMP TABLE configured (id TEXT PRIMARY KEY);
      CREATE TEMP VIEW active AS SELECT id, name FROM issued UNION ALL
      SELECT id, 'Configured key' FROM configured
      WHERE id NOT IN (SELECT id FROM revoked_config) AND id NOT IN (SELECT id FROM issued)`);
    const insert = this.db.prepare('INSERT OR IGNORE INTO configured VALUES (?)');
    for (const key of configured) if (key) insert.run(fingerprint(key));
  }

  watch(recheck: () => void) {
    try {
      return watch(this.dataDir, (_event, name) => {
        if (!name || name === 'api-keys.sqlite' || name.startsWith('api-keys.sqlite-')) recheck();
      }).on('error', () => { /* The heartbeat continues to check active keys. */ });
    } catch { /* Startup can also rely on the heartbeat. */ }
  }

  authenticate(header?: string) {
    if (!header?.startsWith('Bearer ')) return;
    const key = header.slice(7);
    if (this.active(fingerprint(key))) return key;
  }

  active(id: string) { return Boolean(this.db.prepare('SELECT id FROM active WHERE id = ?').get(id)); }

  list() { return this.db.prepare('SELECT id, name FROM active ORDER BY name, id').all(); }
  create(name: string) {
    const key = randomBytes(32).toString('hex');
    const id = fingerprint(key);
    this.db.prepare('INSERT INTO issued VALUES (?, ?)').run(id, name);
    return { id, name, key };
  }
  transaction<T>(workSync: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = workSync();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK');
      throw error;
    }
  }
  // A key can be both issued and configured, so revoking removes it from both sources.
  revoke(id: string) {
    return this.transaction(() => {
      const issued = this.db.prepare('DELETE FROM issued WHERE id = ?').run(id).changes;
      const configured = this.db.prepare(`INSERT OR IGNORE INTO revoked_config
        SELECT id FROM configured WHERE id = ?`).run(id).changes;
      return Boolean(issued || configured);
    });
  }
  close() { this.db.close(); }
}

export function apiKeyRoutes(keys: ApiKeys, accounts: Accounts, disconnect: (id: string) => void): Route[] {
  return [{
    path: /^\/admin\/api-keys(?:\/([a-f0-9]{64}))?$/,
    handle({ req, reply, withJson }, [, id]) {
      const session = req.headers['x-atlas-session'];
      const authorize = () => accounts.adminStatus(typeof session === 'string' ? session : '');
      const status = authorize();
      if (status !== 200) return reply(status, {});
      if (!id && req.method === 'GET') return reply(200, keys.list());
      if (!id && req.method === 'POST') return withJson(body => {
        const current = authorize();
        if (current !== 200) return reply(current, {});
        if (!body || typeof body !== 'object' || !('name' in body) ||
          typeof body.name !== 'string' || !body.name.trim()) return reply(400, {});
        reply(201, keys.create(body.name.trim()));
      });
      if (id && req.method === 'DELETE') {
        if (!keys.revoke(id)) return reply(404, {});
        disconnect(id);
        return reply(200, {});
      }
      reply(405, {});
    }
  }];
}

export { fingerprint };
