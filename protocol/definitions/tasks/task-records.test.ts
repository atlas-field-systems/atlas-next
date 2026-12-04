import assert from 'node:assert/strict';
import test from 'node:test';
import { commandOrder, validate } from '../../index.ts';

test('registration accepts only Protocol Command and Asset setting names', () => {
  const description = { type: 'quadcopter', commands: ['move-to', 'return-home', 'takeoff', 'land'], settings: ['pause'], reports: [] };
  assert.deepEqual(validate('registration', { description, available: ['takeoff'] }), []);
  for (const change of [{ commands: ['hold'] }, { settings: ['speed'] }]) {
    assert.ok(validate('registration', { description: { ...description, ...change }, available: [] }).length);
  }
  assert.ok(validate('setting', { name: 'speed', value: 1 }).length);
});

test('A Task queue is a whole order, including an empty one', () => {
  assert.deepEqual(validate('taskQueue', {"assetId": "a", "queue": ["second", "first"]}), []);
  assert.deepEqual(validate('taskQueue', {"assetId": "a", "queue": []}), []);
  assert.ok(validate('taskQueue', {"assetId": "a"}).length);
  assert.ok(validate('taskQueue', {"assetId": "a", "queue": ["one", "one"]}).length);
});

test('Asset reports its Task state and explains failure', () => {
  assert.deepEqual(validate('taskStateReport', {"taskId": "t", "state": "failed", "reason": "unavailable"}), []);
  assert.deepEqual(validate('taskStateReport', {"taskId": "t", "state": "running"}), []);
  assert.ok(validate('taskStateReport', {"taskId": "t", "state": "failed"}).length);
  assert.ok(validate('taskStateReport', {"taskId": "t", "state": "failed", "reason": " "}).length);
  assert.ok(validate('taskStateReport', {"taskId": "t", "state": "pending"}).length);
  assert.ok(validate('taskStateReport', {"taskId": "t", "state": "queued"}).length);
});

test('Task identifies its Asset, Command and current state', () => {
  assert.deepEqual(validate('task', {"taskId": "t", "assetId": "a", "command": {"name": "land"}, "state": "pending"}), []);
  assert.deepEqual(validate('task', {"taskId": "t", "assetId": "a", "command": {"name": "land"}, "state": "queued"}), []);
  assert.ok(validate('task', {"taskId": "t", "assetId": "a", "command": {"name": "move-to"}, "state": "pending"}).length);
  assert.ok(validate('task', {"taskId": "t", "assetId": "a", "command": {"name": "land"}, "state": "failed"}).length);
});

test('Cancel identifies the Task to stop', () => {
  assert.deepEqual(validate('cancel', {"taskId": "t"}), []);
  assert.ok(validate('cancel', {}).length);
  assert.ok(validate('cancel', {"taskId": ""}).length);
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
  const description = { type: 'quadcopter', commands: ['move-to', 'return-home', 'takeoff', 'land'], settings: [], reports: [] };
  assert.deepEqual(validate('registration', { description, available: [] }), []);
  assert.ok(validate('registration', { description }).length);
  assert.ok(validate('registration', { description, available: ['hold'] }).length);
  assert.ok(validate('registration', { description, available: ['land', 'land'] }).length);
});

test('An availability report names only Protocol Commands, once each', () => {
  assert.deepEqual(validate('commandAvailability', { available: ['move-to', 'land'] }), []);
  assert.deepEqual(validate('commandAvailability', { available: [] }), []);
  assert.ok(validate('commandAvailability', {}).length);
  assert.ok(validate('commandAvailability', { available: ['hold'] }).length);
  assert.ok(validate('commandAvailability', { available: ['land', 'land'] }).length);
  assert.ok(validate('commandAvailability', { available: ['land'], mask: 1 }).length);
});

test('Fieldlink bit positions cover the Protocol Commands in their fixed order', () => {
  assert.deepEqual(commandOrder, ['move-to', 'return-home', 'takeoff', 'land']);
  for (const name of commandOrder) {
    const command = name === 'move-to' ? { name, latitude: 1, longitude: 2 } : { name };
    assert.deepEqual(validate('command', command), []);
  }
});
