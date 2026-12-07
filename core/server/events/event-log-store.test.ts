import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { createEventLogStore, openEventLogFile } from './event-log-store.ts';

function logPath(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-event-log-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, 'events.jsonl');
}

test('an append commits its whole batch before notifying subscribers', t => {
  const path = logPath(t);
  const log = createEventLogStore({ path, stop: assert.fail });
  t.after(log.close);
  const committed: { file: string; entries: readonly string[] }[] = [];
  log.subscribe(entries => committed.push({ file: readFileSync(path, 'utf8'), entries }));
  log.append({ type: 'openRun' }, { type: 'gatewayRegistration', gatewayId: 'gateway' });

  assert.equal(committed.length, 1);
  assert.equal(committed[0].file, '{"type":"openRun"}\n{"type":"gatewayRegistration","gatewayId":"gateway"}\n');
  const [first, second] = committed[0].entries;
  const runId = first.match(/^\{"type":"openRun","cursor":"([a-f0-9-]+)\.1"\}$/)?.[1];
  assert.ok(runId);
  assert.equal(second, `{"type":"gatewayRegistration","gatewayId":"gateway","cursor":"${runId}.2"}`);
});

test('replay resumes after a committed cursor and refuses it in another run', t => {
  const log = createEventLogStore({ path: logPath(t), stop: assert.fail });
  const other = createEventLogStore({ path: logPath(t), stop: assert.fail });
  t.after(() => { log.close(); other.close(); });
  log.append({ type: 'openRun' }, { type: 'gatewayRegistration', gatewayId: 'second' });
  other.append({ type: 'openRun' }, { type: 'gatewayRegistration', gatewayId: 'other' });

  const fromStart = log.read('0');
  assert.equal(fromStart.kind, 'ready');
  const first = fromStart.next();
  const cursor = first?.match(/"cursor":"([a-f0-9-]+\.1)"/)?.[1];
  assert.ok(cursor);
  const resumed = log.read(cursor);
  assert.equal(resumed.kind, 'ready');
  assert.equal(resumed.remaining, 1);
  assert.match(resumed.next() ?? '', /"gatewayId":"second".*\.2"/);
  assert.equal(resumed.next(), undefined);
  assert.equal(other.read(cursor).kind, 'wrongRun');
  assert.equal(log.read('').kind, 'invalidCursor');
  assert.equal(log.read(cursor.replace(/\.1$/, '.3')).kind, 'invalidCursor');
});

for (const failure of ['partial write', 'sync'] as const) {
  test(`a failed ${failure} leaves only committed entries and the next append can succeed`, t => {
    const path = logPath(t);
    let fail = false;
    const log = createEventLogStore({ path, stop: assert.fail, openFile(path) {
      const file = openEventLogFile(path);
      return {
        ...file,
        append(bytes) {
          if (fail && failure === 'partial write') {
            file.append(bytes.subarray(0, 5));
            throw new Error('disk fault');
          }
          file.append(bytes);
        },
        sync() {
          if (fail && failure === 'sync') {
            fail = false;
            throw new Error('disk fault');
          }
          file.sync();
        }
      };
    } });
    t.after(log.close);
    const observed: string[] = [];
    log.subscribe(entries => observed.push(...entries));
    log.append({ type: 'openRun' });

    fail = true;
    assert.throws(() => log.append({ type: 'gatewayRegistration', gatewayId: 'failed' }), /disk fault/);
    fail = false;
    assert.equal(readFileSync(path, 'utf8'), '{"type":"openRun"}\n');
    assert.equal(observed.length, 1);
    log.append({ type: 'gatewayRegistration', gatewayId: 'recovered' });
    assert.equal(readFileSync(path, 'utf8'), '{"type":"openRun"}\n{"type":"gatewayRegistration","gatewayId":"recovered"}\n');
    assert.equal(observed.length, 2);
    assert.match(observed[1], /"gatewayId":"recovered".*\.2"/);
    const replay = log.read('0');
    assert.equal(replay.kind, 'ready');
    assert.deepEqual([replay.next(), replay.next(), replay.next()], [...observed, undefined]);
  });
}

test('a failed rollback stops the run and refuses every later append', t => {
  const path = logPath(t);
  let stopCount = 0;
  let fail = false;
  const log = createEventLogStore({ path, stop: () => { stopCount++; }, openFile(path) {
    const file = openEventLogFile(path);
    return {
      ...file,
      append(bytes) {
        if (!fail) return file.append(bytes);
        file.append(bytes.subarray(0, 1));
        throw new Error('write fault');
      },
      truncate() { throw new Error('rollback fault'); }
    };
  } });
  t.after(log.close);
  const observed: string[] = [];
  log.subscribe(entries => observed.push(...entries));
  log.append({ type: 'openRun' });

  fail = true;
  assert.throws(() => log.append({ type: 'gatewayRegistration' }), /write fault/);
  fail = false;
  assert.throws(() => log.append({ type: 'gatewayRegistration' }), /Event log is closed/);
  assert.equal(stopCount, 1);
  assert.equal(readFileSync(path, 'utf8'), '{"type":"openRun"}\n{');
  assert.equal(observed.length, 1);
  const replay = log.read('0');
  assert.equal(replay.kind, 'ready');
  assert.deepEqual([replay.next(), replay.next()], [...observed, undefined]);
});
