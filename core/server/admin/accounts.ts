import type { Route } from '../http/routing.ts';
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { closeSync, openSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const derive = (password: string, salt: string, length: number) => new Promise<Buffer>((resolve, reject) =>
  scrypt(password, salt, length, (error, result) => error ? reject(error) : resolve(result)));
const salt = () => randomBytes(16).toString('hex');

export class Accounts {
  private db: DatabaseSync;
  private sessions = new Map<string, number | bigint>();

  private readonly open: boolean;

  constructor(dataDir: string, open = false) {
    this.open = open;
    const path = join(dataDir, 'accounts.sqlite');
    closeSync(openSync(path, 'a', 0o600));
    this.db = new DatabaseSync(path, { timeout: 1000 });
    this.db.exec(`CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL,
      role TEXT NOT NULL, salt TEXT NOT NULL, hash BLOB NOT NULL)`);
  }

  private sessionAccount(session: string | undefined) {
    const id = this.sessions.get(session ?? '');
    if (id === undefined) return;
    const row = this.db.prepare('SELECT username, role FROM accounts WHERE id = ?').get(id);
    if (row) return { id, username: row.username, role: row.role };
  }

  sessionActive(session: string) {
    return this.open || Boolean(this.sessionAccount(session));
  }

  logout(session: string) {
    return this.sessions.delete(session);
  }

  adminStatus(session: string | undefined) {
    if (this.open) return 200;
    const actor = this.sessionAccount(session);
    if (!actor) return 401;
    return actor.role === 'Admin' ? 200 : 403;
  }

  close() { this.db.close(); }

  async setup(username: string, password: string) {
    const keySalt = salt();
    const hash = await derive(password, keySalt, 64);
    return this.db.prepare(`INSERT INTO accounts(username, role, salt, hash)
      SELECT ?, 'Admin', ?, ? WHERE NOT EXISTS (SELECT 1 FROM accounts WHERE role = 'Admin')`)
      .run(username, keySalt, hash).changes === 1;
  }

  async handle(path: string, body: unknown, session: string | undefined,
    requireKey: () => void, reply: (status: number, body: unknown) => void) {
    if (!body || typeof body !== 'object') return reply(400, {});
    const username = 'username' in body && typeof body.username === 'string' && body.username;
    const password = 'password' in body && typeof body.password === 'string' && body.password;
    if (path === '/login') {
      if (this.open) return reply(200, { role: 'Admin' });
      if (!username || !password) return reply(400, {});
      const row = this.db.prepare('SELECT * FROM accounts WHERE username = ?').get(username);
      if (!row || typeof row.salt !== 'string' || !(row.hash instanceof Uint8Array) ||
        typeof row.id !== 'number') return reply(401, {});
      const hash = await derive(password, row.salt, 64);
      requireKey();
      if (!timingSafeEqual(hash, row.hash) ||
        !this.db.prepare('SELECT id FROM accounts WHERE id = ? AND hash = ?').get(row.id, hash)) return reply(401, {});
      const token = randomBytes(32).toString('hex');
      this.sessions.set(token, row.id);
      return reply(200, { session: token, role: row.role });
    }
    if (path === '/accounts/password') {
      const actor = this.sessionAccount(session);
      if (!actor) return reply(401, {});
      const { id } = actor;
      if ('username' in body && username !== actor.username) return reply(403, {});
      if (!password) return reply(400, {});
      const keySalt = salt();
      const hash = await derive(password, keySalt, 64);
      requireKey();
      if (this.sessions.get(session ?? '') !== id) return reply(401, {});
      if (!this.db.prepare('UPDATE accounts SET salt = ?, hash = ? WHERE id = ?')
        .run(keySalt, hash, id).changes) return reply(401, {});
      for (const [token, accountId] of this.sessions) {
        if (accountId === id) this.sessions.delete(token);
      }
      return reply(200, {});
    }
    const status = this.adminStatus(session);
    if (status !== 200) return reply(status, {});
    if (!username) return reply(400, {});
    const otherAdmin = "EXISTS (SELECT 1 FROM accounts other WHERE other.role = 'Admin' AND other.username <> accounts.username)";
    const unchanged = () => reply(this.db.prepare('SELECT id FROM accounts WHERE username = ?').get(username) ? 409 : 404, {});
    if (path === '/admin/accounts/remove') {
      const result = this.db.prepare(`DELETE FROM accounts WHERE username = ? AND (role <> 'Admin' OR ${otherAdmin})`).run(username);
      return result.changes ? reply(200, {}) : unchanged();
    }
    const role = 'role' in body && body.role;
    if (role !== 'Admin' && role !== 'Operator') return reply(400, {});
    if (path === '/admin/accounts/role') {
      const result = this.db.prepare(`UPDATE accounts SET role = ? WHERE username = ? AND (? = 'Admin' OR role <> 'Admin' OR ${otherAdmin})`).run(role, username, role);
      return result.changes ? reply(200, {}) : unchanged();
    }
    if (path !== '/admin/accounts/create' || !password) return reply(400, {});
    const keySalt = salt();
    const hash = await derive(password, keySalt, 64);
    requireKey();
    if (this.adminStatus(session) !== 200) return reply(403, {});
    const result = this.db.prepare(`INSERT INTO accounts(username, role, salt, hash)
      VALUES (?, ?, ?, ?) ON CONFLICT(username) DO NOTHING`).run(username, role, keySalt, hash);
    return reply(result.changes ? 201 : 409, {});
  }
}

export function accountRoutes(accounts: Accounts): Route[] {
  return [{
    method: 'POST', path: /^\/(?:login|logout|accounts\/password|admin\/accounts\/(?:create|remove|role))$/,
    handle({ req, withJson, requireKey, reply }, [path]) {
      const session = req.headers['x-atlas-session'];
      if (path === '/logout') {
        if (typeof session !== 'string' || !accounts.logout(session)) return reply(401, {});
        return reply(200, {});
      }
      return withJson(body => accounts.handle(path, body, typeof session === 'string' ? session : undefined, requireKey, reply));
    }
  }];
}
