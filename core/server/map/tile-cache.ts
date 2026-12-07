import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// max-lines: 84
export function tileCache(path: string, limit: number) {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path, { timeout: 1000 });
  db.exec(`PRAGMA auto_vacuum = FULL;
    CREATE TABLE IF NOT EXISTS tiles (
      id TEXT PRIMARY KEY,
      bytes BLOB NOT NULL,
      fetched_at INTEGER NOT NULL,
      reads INTEGER NOT NULL DEFAULT 0,
      last_read INTEGER NOT NULL,
      protected INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS eviction_order ON tiles (reads, last_read, id) WHERE protected = 0;
    CREATE TABLE IF NOT EXISTS operating_area (singleton INTEGER PRIMARY KEY CHECK (singleton = 1), info TEXT NOT NULL)`);
  const read = db.prepare('SELECT bytes, fetched_at FROM tiles WHERE id = ?');
  const recordRead = db.prepare('UPDATE tiles SET reads = reads + 1, last_read = ? WHERE id = ?');
  const put = db.prepare(`INSERT INTO tiles (id, bytes, fetched_at, reads, last_read, protected) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (id) DO UPDATE SET bytes = excluded.bytes, fetched_at = excluded.fetched_at, protected = excluded.protected`);
  const size = db.prepare('SELECT length(bytes) AS size FROM tiles WHERE id = ?');
  // Preparing an operating area can protect these same rows, including when a fetch replaces their bytes.
  const evict = db.prepare(`DELETE FROM tiles WHERE id = (
    SELECT id FROM tiles WHERE protected = 0 ORDER BY reads, last_read, id LIMIT 1
  ) RETURNING length(bytes) AS size`);
  const saveArea = db.prepare('INSERT OR REPLACE INTO operating_area VALUES (1, ?)');
  let covers: ((id: string) => boolean) | undefined;
  db.function('in_operating_area', id => Number(typeof id === 'string' && Boolean(covers?.(id))));
  let total = Number(db.prepare('SELECT coalesce(sum(length(bytes)), 0) AS total FROM tiles').get()?.total);

  function prune(bytes: number) {
    while (bytes > limit) {
      const dropped = evict.get();
      if (!dropped) break;
      bytes -= Number(dropped.size);
    }
    return bytes;
  }

  function transaction<T>(change: () => T) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const next = change();
      db.exec('COMMIT');
      return next;
    } finally {
      if (db.isTransaction) db.exec('ROLLBACK');
    }
  }

  total = transaction(() => prune(total));
  return {
    readArea() { return db.prepare('SELECT info FROM operating_area').get()?.info; },
    saveArea(info: string) { saveArea.run(info); },
    replaceArea(info: string | null, coverage?: (id: string) => boolean) {
      covers = coverage;
      try {
        total = transaction(() => {
          if (info === null) db.exec('DELETE FROM operating_area');
          else saveArea.run(info);
          db.exec('UPDATE tiles SET protected = in_operating_area(id) WHERE protected <> in_operating_area(id)');
          return prune(total);
        });
      } finally {
        covers = undefined;
      }
    },
    get(id: string) {
      const tile = read.get(id);
      if (tile?.bytes instanceof Uint8Array && typeof tile.fetched_at === 'number') {
        return { bytes: tile.bytes, fetchedAt: tile.fetched_at };
      }
    },
    recordRead(id: string) { recordRead.run(Date.now(), id); },
    put(id: string, bytes: Uint8Array, reads: number, protectedTile: boolean) {
      if (bytes.byteLength > limit && !protectedTile) return;
      total = transaction(() => {
        const previous = Number(size.get(id)?.size ?? 0);
        const now = Date.now();
        put.run(id, bytes, now, reads, now, Number(protectedTile));
        return prune(total - previous + bytes.byteLength);
      });
    },
    close: () => db.close()
  };
}
