import assert from 'node:assert/strict';
import test from 'node:test';
import { validate } from './index.ts';

test('registration accepts only Protocol Command and Asset setting names', () => {
  const description = { commands: ['move-to', 'return-home', 'takeoff', 'land'], settings: ['pause'], reports: [] };
  assert.deepEqual(validate('registration', { description }), []);
  for (const change of [{ commands: ['hold'] }, { settings: ['speed'] }]) {
    assert.ok(validate('registration', { description: { ...description, ...change } }).length);
  }
  assert.ok(validate('setting', { name: 'speed', value: 1 }).length);
});

test('Asset confirms its entire ordered queue, including an empty queue', () => {
  assert.deepEqual(validate('queueConfirmation', {"assetId": "a", "queue": ["second", "first"]}), []);
  assert.deepEqual(validate('queueConfirmation', {"assetId": "a", "queue": []}), []);
  assert.ok(validate('queueConfirmation', {"assetId": "a"}).length);
  assert.ok(validate('queueConfirmation', {"assetId": "a", "queue": ["one", "one"]}).length);
});

test('Asset reports its Task state and explains failure', () => {
  assert.deepEqual(validate('taskStateReport', {"taskId": "t", "state": "failed", "reason": "unavailable"}), []);
  assert.deepEqual(validate('taskStateReport', {"taskId": "t", "state": "queued"}), []);
  assert.ok(validate('taskStateReport', {"taskId": "t", "state": "failed"}).length);
  assert.ok(validate('taskStateReport', {"taskId": "t", "state": "failed", "reason": " "}).length);
  assert.ok(validate('taskStateReport', {"taskId": "t", "state": "pending"}).length);
});

test('Task identifies its Asset, Command and current state', () => {
  assert.deepEqual(validate('task', {"taskId": "t", "assetId": "a", "command": {"name": "land"}, "state": "pending"}), []);
  assert.ok(validate('task', {"taskId": "t", "assetId": "a", "command": {"name": "move-to"}, "state": "pending"}).length);
  assert.ok(validate('task', {"taskId": "t", "assetId": "a", "command": {"name": "land"}, "state": "failed"}).length);
});

test('Cancel identifies the Task to stop', () => {
  assert.deepEqual(validate('cancel', {"taskId": "t"}), []);
  assert.ok(validate('cancel', {}).length);
  assert.ok(validate('cancel', {"taskId": ""}).length);
});

test('Queue change requests append or placement beside one other Task', () => {
  assert.deepEqual(validate('queueChangeRequest', {"taskId": "t"}), []);
  assert.deepEqual(validate('queueChangeRequest', {"taskId": "t", "before": "u"}), []);
  assert.deepEqual(validate('queueChangeRequest', {"taskId": "t", "after": "u"}), []);
  assert.ok(validate('queueChangeRequest', {"before": "t"}).length);
  assert.ok(validate('queueChangeRequest', {"taskId": "t", "before": "u", "after": "v"}).length);
});

test('move-to accepts an optional altitude in meters', () => {
  const move = { name: 'move-to', latitude: 1, longitude: 2 };
  assert.deepEqual(validate('command', move), []);
  assert.deepEqual(validate('command', { ...move, altitude: 12.5 }), []);
  assert.ok(validate('command', { ...move, altitude: '12.5' }).length);
});

test('Asset descriptions declare only Protocol report kinds', () => {
  const description = { commands: [], settings: [], reports: ['position', 'battery', 'setting', 'contact', 'observation'] };
  assert.deepEqual(validate('assetDescription', description), []);
  assert.ok(validate('assetDescription', { ...description, reports: ['temperature'] }).length);
});
