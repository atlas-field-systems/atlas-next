import assert from 'node:assert/strict';
import test from 'node:test';
import { pictureChanges } from '../core/server/events/picture.ts';
import { createPictureReplica } from './picture-replica.ts';
import answerKey from './testing/picture-stream.json' with { type: 'json' };

const gateway = { gatewayId: '30cf671c-7a48-4de2-b618-7dfca2cfb28f', inContact: true };
const picture = { gateways: [gateway], assets: [], tasks: [], taskQueues: [], observations: [], geoFeatures: [], objects: [] };
const asset = {
  assetId: 'A1', gatewayId: gateway.gatewayId, inContact: true,
  description: { type: 'rover', commands: [], reports: ['position', 'battery'], settings: [] },
  availableCommands: [], requestedSettings: [],
  reports: { position: { latitude: 51, longitude: 1, altitude: 2, heading: 3 }, battery: { percent: 60 } }
};

test('the Picture replica applies a snapshot, change and removal', () => {
  const replica = createPictureReplica();
  assert.deepEqual(replica.apply({ type: 'picture', ...picture }), { kind: 'applied', picture, unreadable: [] });
  const disconnected = { ...gateway, inContact: false };
  assert.deepEqual(replica.apply({ type: 'pictureChange', changed: { gateways: [disconnected] }, removed: {} }), {
    kind: 'applied', picture: { ...picture, gateways: [disconnected] }, unreadable: []
  });
  assert.deepEqual(replica.apply({ type: 'pictureChange', changed: {}, removed: { gateways: [gateway.gatewayId] } }), {
    kind: 'applied', picture: { ...picture, gateways: [] }, unreadable: []
  });
});

test('an unreadable Asset report retains its last good value while other parts update', () => {
  const replica = createPictureReplica();
  replica.apply({ type: 'picture', ...picture, assets: [asset] });
  const position = { ...asset.reports.position, longitude: 2 };
  const updatedAsset = { ...asset, reports: { position, battery: { percent: 60 } } };
  const updatedPicture = { ...picture, assets: [updatedAsset] };
  const change = { ...asset, reports: { position, battery: { percent: 'unreadable' } } };
  const unreadable = [{ collection: 'assets', id: 'A1', assetId: 'A1', parts: ['reports.battery'], record: updatedAsset,
    location: { kind: 'coordinates', latitude: 51, longitude: 2 } }];

  assert.deepEqual(replica.apply({ type: 'pictureChange', changed: { assets: [change] }, removed: {} }), {
    kind: 'applied', picture: updatedPicture, unreadable
  });
  assert.deepEqual(replica.apply({ type: 'picture', ...picture, assets: [change] }), {
    kind: 'applied', picture: updatedPicture, unreadable
  });
  const recovered = { ...asset, reports: { position } };
  assert.deepEqual(replica.apply({ type: 'pictureChange', changed: { assets: [recovered] }, removed: {} }), {
    kind: 'applied', picture: { ...picture, assets: [recovered] }, unreadable: []
  });
});

test('new unreadable records retain readable identity and location even without a usable row', () => {
  const replica = createPictureReplica();
  const { description: _description, ...withoutDescription } = asset;
  const known = { ...withoutDescription, description: false };
  const { assetId: _assetId, ...anonymous } = withoutDescription;
  const location = { kind: 'coordinates', latitude: 51, longitude: 1 };

  assert.deepEqual(replica.apply({ type: 'picture', ...picture, assets: [known, anonymous, null] }), {
    kind: 'applied', picture, unreadable: [
      { collection: 'assets', id: 'A1', assetId: 'A1', parts: ['description'], record: withoutDescription, location },
      { collection: 'assets', parts: ['assetId', 'description'], record: anonymous, location },
      { collection: 'assets', parts: ['record'], record: {} }
    ]
  });
  assert.deepEqual(replica.apply({ type: 'picture', ...picture }), { kind: 'applied', picture, unreadable: [] });
});

test('an unreadable Task names its Asset and stays reported until it is removed', () => {
  const replica = createPictureReplica();
  replica.apply({ type: 'picture', ...picture });
  const task = { taskId: 'T1', assetId: 'A1', state: 'pending', command: false };
  const change = { type: 'pictureChange', changed: { tasks: [{ task, requests: {} }] }, removed: {} };
  const unreadable = [{ collection: 'tasks', id: 'T1', assetId: 'A1', parts: ['task'], record: { requests: {} } }];
  assert.deepEqual(replica.apply(change), { kind: 'applied', picture, unreadable });
  assert.deepEqual(replica.apply({ type: 'pictureChange', changed: {}, removed: {} }), {
    kind: 'applied', picture, unreadable
  });
  const queue = { assetId: 'A2', queue: ['T1'], wanted: [], awaitingAsset: false, stale: false };
  assert.deepEqual(replica.apply({ type: 'pictureChange', changed: { taskQueues: [queue] }, removed: {} }), {
    kind: 'applied', picture: { ...picture, taskQueues: [queue] }, unreadable: [{ ...unreadable[0], assetId: 'A2' }]
  });
  assert.deepEqual(replica.apply({ type: 'pictureChange', changed: {}, removed: { tasks: ['T1'] } }), {
    kind: 'applied', picture: { ...picture, taskQueues: [queue] }, unreadable: []
  });
});

test('a known Task keeps its last good owner when an update changes its Asset', () => {
  const replica = createPictureReplica();
  const task = { taskId: 'T1', assetId: 'A1', state: 'queued', command: { name: 'return-home' } };
  const queue = { assetId: 'A2', queue: [], wanted: ['T1'], awaitingAsset: true, stale: false };
  const original = { ...picture, tasks: [{ task, requests: {} }], taskQueues: [queue] };
  replica.apply({ type: 'picture', ...original });

  for (const assetId of [null, 'garbled', 'A2']) {
    const result = replica.apply({ type: 'pictureChange', removed: {},
      changed: { tasks: [{ task: { ...task, state: 'running', assetId }, requests: {} }] } });
    assert.equal(result.kind, 'applied');
    assert.deepEqual(result.picture, original);
    assert.deepEqual(result.unreadable.map(issue => issue.assetId), ['A1']);
  }
});

test('a malformed Picture message leaves the last good values intact and requires a fresh snapshot', () => {
  const replica = createPictureReplica();
  const change = { type: 'pictureChange', changed: { assets: [{ ...asset, reports: {} }] }, removed: {} };
  const unreadableMessage = { kind: 'unreadableMessage' };
  assert.deepEqual(replica.apply(change), unreadableMessage);
  const initial = replica.apply({ type: 'picture', ...picture, assets: [asset] });
  assert.deepEqual(replica.apply({ ...change, removed: { gateways: null } }), unreadableMessage);
  assert.deepEqual(replica.apply(change), unreadableMessage);
  assert.deepEqual(replica.apply({ type: 'picture', assets: [] }), unreadableMessage);

  const reports = { ...asset.reports, battery: false };
  const result = replica.apply({ type: 'picture', ...picture, assets: [{ ...asset, reports }] });
  assert.equal(result.kind, 'applied');
  assert.equal(initial.kind, 'applied');
  assert.deepEqual(result.picture, initial.picture);
});

test('recorded Core messages rebuild each matching /picture response', () => {
  const replica = createPictureReplica();
  let expected;
  for (const { message, picture, unreadable } of answerKey) {
    // Entries that omit a picture leave the previous answer intact.
    expected = picture ?? expected;
    const result = replica.apply(message);
    assert.equal(result.kind, 'applied');
    assert.deepEqual(result.picture, expected);
    assert.deepEqual(result.unreadable.flatMap(issue => issue.parts), unreadable ?? []);
  }
});

test('Core change detection and the replica agree on a sequence of Pictures without a socket', () => {
  const changes = pictureChanges();
  const replica = createPictureReplica();
  const [first, ...rest] = answerKey.flatMap(entry => !entry.unreadable && entry.picture ? [entry.picture] : []);
  changes(first);
  assert.deepEqual(replica.apply({ type: 'picture', ...first }), { kind: 'applied', picture: first, unreadable: [] });

  const emptied = { ...first, tasks: [], observations: [], objects: [] };
  for (const picture of [...rest, emptied, first]) {
    const delta = changes(picture);
    assert.ok(delta);
    assert.deepEqual(replica.apply({ type: 'pictureChange', ...delta }), { kind: 'applied', picture, unreadable: [] });
    assert.equal(changes(picture), undefined);
  }
});
