import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const maximum = 999_999_999_999_999;
const kinds = ['A', 'T', 'O', 'P'] as const;
type IdKind = typeof kinds[number];

export class IdCounterExhausted extends Error {
  constructor(kind: IdKind) { super('ID counter exhausted for ' + kind); }
}

export function openIdCounters(dataDir: string, floors: unknown) {
  if (!floors || typeof floors !== 'object' || Array.isArray(floors)) {
    throw new Error('idCounterFloors must be an object');
  }
  const entries = Object.entries(floors).map(([kind, floor]: [string, unknown]): [string, number] => {
    if (!kinds.some(prefix => prefix === kind) || typeof floor !== 'number' ||
        !Number.isInteger(floor) || floor < 0 || floor > maximum) {
      throw new Error('Invalid idCounterFloors entry for ' + kind);
    }
    return [kind, floor];
  });

  const db = new DatabaseSync(join(dataDir, 'id-counters.sqlite'), { timeout: 1000 });
  try {
    db.exec(`PRAGMA synchronous = EXTRA;
      CREATE TABLE IF NOT EXISTS counters (kind TEXT PRIMARY KEY, last INTEGER NOT NULL)`);
    const raise = db.prepare(`INSERT INTO counters VALUES (?, ?)
      ON CONFLICT(kind) DO UPDATE SET last = excluded.last WHERE excluded.last > last`);
    for (const [kind, floor] of entries) raise.run(kind, floor);
    const next = db.prepare(`INSERT INTO counters VALUES (?, 1)
      ON CONFLICT(kind) DO UPDATE SET last = last + 1 WHERE last < ? RETURNING last`);
    return {
      issue(kind: IdKind) {
        // Drain RETURNING so SQLite has committed the counter before it leaves this function.
        const [row] = next.all(kind, maximum);
        if (!row) throw new IdCounterExhausted(kind);
        return kind + row.last;
      },
      close() { db.close(); }
    };
  } catch (error) {
    db.close();
    throw error;
  }
}

export type IssueId = ReturnType<typeof openIdCounters>['issue'];
