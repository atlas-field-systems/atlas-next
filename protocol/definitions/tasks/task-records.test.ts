import assert from 'node:assert/strict';
import test from 'node:test';
import { commandOrder, validate } from '../../index.ts';

test('A Task queue is a whole order, including an empty one', () => {
  assert.deepEqual(validate('taskQueue', {"assetId": "A1", "queue": ["T2", "T1"]}), []);
  assert.deepEqual(validate('taskQueue', {"assetId": "A1", "queue": []}), []);
  assert.ok(validate('taskQueue', {"assetId": "A1"}).length);
  assert.ok(validate('taskQueue', {"assetId": "A1", "queue": ["T1", "T1"]}).length);
});

test('Asset reports its Task state and explains failure', () => {
  assert.deepEqual(validate('taskStateReport', {"taskId": "T1", "state": "failed", "reason": "unavailable"}), []);
  assert.deepEqual(validate('taskStateReport', {"taskId": "T1", "state": "running"}), []);
  assert.ok(validate('taskStateReport', {"taskId": "T1", "state": "failed"}).length);
  assert.ok(validate('taskStateReport', {"taskId": "T1", "state": "failed", "reason": " "}).length);
  assert.ok(validate('taskStateReport', {"taskId": "T1", "state": "pending"}).length);
  assert.ok(validate('taskStateReport', {"taskId": "T1", "state": "queued"}).length);
});

test('Task identifies its Asset, Command and current state', () => {
  assert.deepEqual(validate('task', {"taskId": "T1", "assetId": "A1", "command": {"name": "land"}, "state": "pending"}), []);
  assert.deepEqual(validate('task', {"taskId": "T1", "assetId": "A1", "command": {"name": "land"}, "state": "queued"}), []);
  assert.ok(validate('task', {"taskId": "T1", "assetId": "A1", "command": {"name": "move-to"}, "state": "pending"}).length);
  assert.ok(validate('task', {"taskId": "T1", "assetId": "A1", "command": {"name": "land"}, "state": "failed"}).length);
});

test('Cancel identifies the Task to stop', () => {
  assert.deepEqual(validate('cancel', {"taskId": "T1"}), []);
  assert.ok(validate('cancel', {}).length);
  assert.ok(validate('cancel', {"taskId": ""}).length);
});

test('Core-issued IDs are a kind letter and a counter from 1', () => {
  const task = { taskId: 'T42', assetId: 'A1', command: { name: 'land' }, state: 'pending' };
  assert.deepEqual(validate('task', task), []);
  assert.deepEqual(validate('task', { ...task, taskId: 'T999999999999999' }), []);
  for (const taskId of ['42', 't42', 'T0', 'T042', 'A42', 'T1000000000000000', '6f1c2a9e-4d1b-4a8e-9f0a-2b3c4d5e6f70']) {
    assert.ok(validate('task', { ...task, taskId }).length, taskId);
  }
  assert.ok(validate('task', { ...task, assetId: 'T1' }).length);
});

test('Task records refuse an ID of the wrong kind', () => {
  assert.ok(validate('taskQueue', { assetId: 'T1', queue: ['T1'] }).length);
  assert.ok(validate('taskQueue', { assetId: 'A1', queue: ['A1'] }).length);
  assert.ok(validate('taskStateReport', { taskId: 'A1', state: 'running' }).length);
  assert.ok(validate('cancel', { taskId: 'O1' }).length);
});

test('move-to accepts an optional altitude in meters', () => {
  const move = { name: 'move-to', latitude: 1, longitude: 2 };
  assert.deepEqual(validate('command', move), []);
  assert.deepEqual(validate('command', { ...move, altitude: 12.5 }), []);
  assert.ok(validate('command', { ...move, altitude: '12.5' }).length);
});

test('Asset descriptions declare only Protocol report kinds', () => {
  const description = { type: 'quadcopter', commands: [], settings: [], reports: ['position', 'battery', 'setting', 'observation'] };
  assert.deepEqual(validate('assetDescription', description), []);
  assert.ok(validate('assetDescription', { ...description, reports: ['temperature'] }).length);
  // The gateway's Fieldlink judges contact for every Asset (D20), so an Asset never declares it.
  assert.ok(validate('assetDescription', { ...description, reports: ['contact'] }).length);
});

test('An Asset registers with the Commands it can run right now', () => {
  const description = { type: 'quadcopter', commands: commandOrder, settings: ['pause'], reports: [] };
  assert.deepEqual(validate('registration', { description, availableCommands: ['takeoff'] }), []);
  assert.ok(validate('registration', { description }).length);
  for (const change of [{ commands: ['hold'] }, { settings: ['speed'] }]) {
    assert.ok(validate('registration', { description: { ...description, ...change }, availableCommands: [] }).length);
  }
  assert.ok(validate('setting', { name: 'speed', value: 1 }).length);
});

test('An availability report names only Protocol Commands, once each', () => {
  assert.deepEqual(validate('commandAvailability', { availableCommands: commandOrder }), []);
  assert.deepEqual(validate('commandAvailability', { availableCommands: [] }), []);
  assert.ok(validate('commandAvailability', {}).length);
  assert.ok(validate('commandAvailability', { availableCommands: ['hold'] }).length);
  assert.ok(validate('commandAvailability', { availableCommands: ['land', 'land'] }).length);
  assert.ok(validate('commandAvailability', { availableCommands: ['land'], mask: 1 }).length);
});

test('Fieldlink bit positions cover the Protocol Commands in their fixed order', () => {
  assert.deepEqual(commandOrder, ['move-to', 'return-home', 'takeoff', 'land']);
  for (const name of commandOrder) {
    const command = name === 'move-to' ? { name, latitude: 1, longitude: 2 } : { name };
    assert.deepEqual(validate('command', command), []);
  }
});

test('Note text refuses characters outside the note rule', () => {
  const note = (text: string) => [
    validate('taskStateReport', { taskId: 'T1', state: 'failed', reason: text }),
    validate('task', { taskId: 'T1', assetId: 'A1', command: { name: 'land' }, state: 'failed', reason: text }),
  ];
  for (const text of ['drain cover loose 🌲 é', 'two\tcolumns\nand\r\nlines', '\u{3FFFF}', '\u{C0000}']) {
    assert.deepEqual(note(text), [[], []], JSON.stringify(text));
  }
  for (const text of ['drive\u0004cut out', 'page\fbreak', 'x\u0085', 'half \uD800', '\u{40000}', '\u{BFFFF}']) {
    assert.ok(note(text).every(errors => errors.length), JSON.stringify(text));
  }
});
