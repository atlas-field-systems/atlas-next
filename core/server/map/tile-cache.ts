import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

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
    CREATE INDEX IF NOT EXISTS eviction_order ON tiles (reads, last_read, id) WHERE protected = 0`);
  const read = db.prepare('SELECT bytes, fetched_at FROM tiles WHERE id = ?');
  const recordRead = db.prepare('UPDATE tiles SET reads = reads + 1, last_read = ? WHERE id = ?');
  const put = db.prepare(`INSERT INTO tiles (id, bytes, fetched_at, reads, last_read) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (id) DO UPDATE SET bytes = excluded.bytes, fetched_at = excluded.fetched_at`);
  const size = db.prepare('SELECT length(bytes) AS size FROM tiles WHERE id = ?');
  // Preparing an operating area can protect these same rows, including when a fetch replaces their bytes.
  const evict = db.prepare(`DELETE FROM tiles WHERE id = (
    SELECT id FROM tiles WHERE protected = 0 ORDER BY reads, last_read, id LIMIT 1
  ) RETURNING length(bytes) AS size`);
  let total = Number(db.prepare('SELECT coalesce(sum(length(bytes)), 0) AS total FROM tiles').get()?.total);

  function prune(bytes: number) {
    while (bytes > limit) {
      const dropped = evict.get();
      if (!dropped) break;
      bytes -= Number(dropped.size);
    }
    return bytes;
  }

  function update(change: () => number) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const next = prune(change());
      db.exec('COMMIT');
      total = next;
    } finally {
      if (db.isTransaction) db.exec('ROLLBACK');
    }
  }

  update(() => total);
  return {
    get(id: string) {
      const tile = read.get(id);
      if (tile?.bytes instanceof Uint8Array && typeof tile.fetched_at === 'number') {
        return { bytes: tile.bytes, fetchedAt: tile.fetched_at };
      }
    },
    recordRead(id: string) { recordRead.run(Date.now(), id); },
    put(id: string, bytes: Uint8Array, reads: number) {
      if (bytes.byteLength > limit) return;
      update(() => {
        const previous = Number(size.get(id)?.size ?? 0);
        const now = Date.now();
        put.run(id, bytes, now, reads, now);
        return total - previous + bytes.byteLength;
      });
    },
    close: () => db.close()
  };
}
