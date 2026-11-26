import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function createRun(dataDir: string) {
  const runs = join(dataDir, 'runs');
  mkdirSync(runs, { recursive: true });
  const directory = mkdtempSync(join(runs, new Date().toISOString().replaceAll(':', '-') + '-'));
  const eventLog = join(directory, 'events.jsonl');
  writeFileSync(eventLog, '');
  function diagnostic(message: string) {
    appendFileSync(join(directory, 'diagnostic.log'), new Date().toISOString() + ' ' + message + '\n');
  }
  return { directory, eventLog, diagnostic };
}
