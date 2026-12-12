import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { isRecord } from '../../../shared/record.ts';
import { createEventLogStore, openEventLogFile } from './event-log-store.ts';

function logPath(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-event-log-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, 'events.jsonl');
}

function parseEntry(line: string) {
  const entry: unknown = JSON.parse(line);
  assert.ok(isRecord(entry));
  return entry;
}

function parseLines(file: string) {
  const lines = file.split('\n');
  assert.equal(lines.pop(), '');
  return lines.map(parseEntry);
}

test('an append commits its whole batch before notifying subscribers', t => {
  const path = logPath(t);
  const log = createEventLogStore({ path, stop: assert.fail });
  t.after(log.close);
  const committed: { file: string; entries: readonly string[] }[] = [];
  log.subscribe(entries => committed.push({ file: readFileSync(path, 'utf8'), entries }));
  log.append({ type: 'openRun' }, { type: 'gatewayRegistration', gatewayId: 'gateway' });

  assert.equal(committed.length, 1);
  assert.deepEqual(parseLines(committed[0].file),
    [{ type: 'openRun' }, { type: 'gatewayRegistration', gatewayId: 'gateway' }]);
  const frames = committed[0].entries.map(parseEntry);
  const { cursor } = frames[0];
  assert.ok(typeof cursor === 'string');
  const runId = cursor.match(/^([a-f0-9-]+)\.1$/)?.[1];
  assert.ok(runId);
  assert.deepEqual(frames, [
    { type: 'openRun', cursor: runId + '.1' },
    { type: 'gatewayRegistration', gatewayId: 'gateway', cursor: runId + '.2' }
  ]);
});

test('a failed commit notification leaves the append successful and notifies later subscribers', t => {
  const fault = new Error('subscriber failed');
  const failures: unknown[] = [];
  const log = createEventLogStore({ path: logPath(t), stop: assert.fail, onSubscriberError(error: unknown) {
    failures.push(error);
    throw new Error('diagnostic failed');
  } });
  t.after(log.close);
  const received: string[] = [];
  log.subscribe(() => { throw fault; });
  log.subscribe(entries => received.push(...entries));

  log.append({ type: 'openRun' });

  const replay = log.read('0');
  assert.equal(replay.kind, 'ready');
  assert.equal(received.length, 1);
  assert.equal(replay.next(), received[0]);
  assert.equal(parseEntry(received[0]).type, 'openRun');
  assert.deepEqual(failures, [fault]);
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
  assert.ok(first);
  const { cursor } = parseEntry(first);
  assert.ok(typeof cursor === 'string');
  assert.match(cursor, /^[a-f0-9-]+\.1$/);
  const resumed = log.read(cursor);
  assert.equal(resumed.kind, 'ready');
  assert.equal(resumed.remaining, 1);
  const second = resumed.next();
  assert.ok(second);
  assert.deepEqual(parseEntry(second), {
    type: 'gatewayRegistration', gatewayId: 'second', cursor: cursor.replace(/\.1$/, '.2')
  });
  assert.equal(resumed.next(), undefined);
  assert.equal(other.read(cursor).kind, 'wrongRun');
  assert.equal(log.read('').kind, 'invalidCursor');
  assert.equal(log.read(cursor.replace(/\.1$/, '.3')).kind, 'invalidCursor');
});

test('resuming amid large records reads only nearby evidence and follows later appends', t => {
  const log = createEventLogStore({ path: logPath(t), stop: assert.fail, openFile(path) {
    const file = openEventLogFile(path);
    return {
      ...file,
      read(offset: number, length: number) {
        assert.ok(length <= 128 * 1024, 'replay tried to load more than one large event');
        return file.read(offset, length);
      }
    };
  } });
  t.after(log.close);
  const live: string[] = [];
  log.subscribe(entries => live.push(...entries));
  const observation = { type: 'observation', description: 'é'.repeat(48 * 1024) };
  const contact = { type: 'gatewayContact', inContact: true };
  log.append(observation, contact, contact, observation, observation, contact);
  const { cursor } = parseEntry(live[1]);
  assert.ok(typeof cursor === 'string');
  const resumed = log.read(cursor);
  assert.equal(resumed.kind, 'ready');
  assert.equal(resumed.next(), live[2]);
  log.append(contact, observation);
  assert.equal(resumed.remaining, 5);
  for (const expected of live.slice(3)) assert.equal(resumed.next(), expected);
  assert.equal(resumed.next(), undefined);
});

test('a disk read failure leaves replay at the unread event and live delivery continues', t => {
  let unavailable = true;
  const log = createEventLogStore({ path: logPath(t), stop: assert.fail, openFile(path) {
    const file = openEventLogFile(path);
    return {
      ...file,
      read(offset: number, length: number) {
        if (unavailable) throw new Error('read fault');
        return file.read(offset, length);
      }
    };
  } });
  t.after(log.close);
  const live: string[] = [];
  log.subscribe(entries => live.push(...entries));
  log.append({ type: 'openRun' });
  const replay = log.read('0');
  assert.equal(replay.kind, 'ready');
  assert.throws(() => replay.next(), /read fault/);
  assert.equal(replay.remaining, 1);

  log.append({ type: 'gatewayRegistration', gatewayId: 'second' });
  unavailable = false;
  assert.equal(live.length, 2);
  assert.deepEqual([replay.next(), replay.next(), replay.next()], [...live, undefined]);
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
    assert.deepEqual(parseLines(readFileSync(path, 'utf8')), [{ type: 'openRun' }]);
    assert.equal(observed.length, 1);
    log.append({ type: 'gatewayRegistration', gatewayId: 'recovered' });
    assert.deepEqual(parseLines(readFileSync(path, 'utf8')),
      [{ type: 'openRun' }, { type: 'gatewayRegistration', gatewayId: 'recovered' }]);
    assert.equal(observed.length, 2);
    const { cursor } = parseEntry(observed[0]);
    assert.ok(typeof cursor === 'string');
    assert.match(cursor, /^[a-f0-9-]+\.1$/);
    assert.deepEqual(parseEntry(observed[1]), {
      type: 'gatewayRegistration', gatewayId: 'recovered', cursor: cursor.replace(/\.1$/, '.2')
    });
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
  const [committed, ...uncommitted] = readFileSync(path, 'utf8').split('\n');
  assert.deepEqual(parseEntry(committed), { type: 'openRun' });
  assert.deepEqual(uncommitted, ['{']);
  assert.equal(observed.length, 1);
  const replay = log.read('0');
  assert.equal(replay.kind, 'ready');
  assert.deepEqual([replay.next(), replay.next()], [...observed, undefined]);
});
