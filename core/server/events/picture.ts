import type { GatewayContact, GatewayId } from '../assets/contact.ts';
import type { Assets } from '../assets/assets.ts';
import type { Tasks } from '../tasks/tasks.ts';
import type { objectRoutes } from '../http/objects.ts';
import type { geoFeatureRoutes } from '../map/geo-features.ts';
import type { Observations } from '../observations/observations.ts';
import { pictureCollections, pictureRecordKey, type PictureCollection } from '../../../shared/picture-replica.ts';

export function pictureReader(contact: GatewayContact, assets: Assets, tasks: Tasks, observations: Observations,
  features: ReturnType<typeof geoFeatureRoutes>, objects: ReturnType<typeof objectRoutes>) {
  function snapshot(gatewayId?: GatewayId) {
    const visible = (assetId: string) => !gatewayId || assets.gatewayFor(assetId) === gatewayId;
    return {
      gateways: gatewayId ? [] : contact.snapshot(),
      assets: assets.list().filter(row => visible(row.assetId)),
      tasks: tasks.list().filter(row => visible(row.task.assetId)),
      taskQueues: tasks.listQueues().filter(row => visible(row.assetId)),
      observations: gatewayId ? [] : observations.picture(),
      geoFeatures: gatewayId ? [] : Array.from(features.geoFeatures.values()),
      objects: gatewayId ? [] : Array.from(objects.objects.values())
    };
  }
  function owner(name: PictureCollection, id: string) {
    if (name === 'assets' || name === 'taskQueues') return assets.gatewayFor(id);
    if (name === 'tasks') {
      const task = tasks.find(id);
      if (task) return assets.gatewayFor(task.assetId);
    }
  }
  return { snapshot, owner, asset: (id: string) => assets.get(id) };
}

export type PictureReader = ReturnType<typeof pictureReader>;
type Audience = GatewayId | undefined;
type Changes = {
  changed: Partial<Record<PictureCollection, object[]>>;
  removed: Partial<Record<PictureCollection, string[]>>;
};

// Only these reports affect a single Asset and leave contact, queues and Observations alone.
function reportedAsset(event: object) {
  if ('type' in event && event.type === 'report' && 'assetId' in event && typeof event.assetId === 'string' &&
    'kind' in event && (event.kind === 'position' || event.kind === 'battery' || event.kind === 'camera' ||
      event.kind === 'setting' || event.kind === 'commandAvailability')) return event.assetId;
}

type Rows = Record<PictureCollection, readonly object[]>;

export function pictureChanges() {
  const previous = new Map<PictureCollection, Map<string, object | string>>();
  return (picture: Rows | { assets: readonly object[] }): Changes | undefined => {
    const changed: Changes['changed'] = {};
    const removed: Changes['removed'] = {};
    const complete = 'gateways' in picture;
    for (const name of pictureCollections) {
      if (!complete && name !== 'assets') continue;
      const rows = complete ? picture[name] : picture.assets;
      const immutable = name === 'observations' || name === 'geoFeatures' || name === 'objects';
      const before = previous.get(name) ?? new Map<string, object | string>();
      const next = complete ? new Map<string, object | string>() : before;
      for (const row of rows) {
        const id = pictureRecordKey(name, row);
        if (id === undefined) throw new Error('Missing Picture record ID in ' + name);
        const value = immutable ? row : JSON.stringify(row);
        if (before.get(id) !== value) (changed[name] ??= []).push(row);
        next.set(id, value);
        if (complete) before.delete(id);
      }
      if (complete && before.size) removed[name] = [...before.keys()];
      previous.set(name, next);
    }
    if (Object.keys(changed).length || Object.keys(removed).length) return { changed, removed };
  };
}

type Deliver = (frame: string) => void;

export function pictureStreams(reader: PictureReader) {
  const listeners = new Map<Audience, Set<Deliver>>();
  let compare: ReturnType<typeof pictureChanges> | undefined;
  let pending: object[] = [];

  function send(scope: Audience, delta: Changes) {
    const clients = listeners.get(scope);
    if (!clients) return;
    const frame = JSON.stringify({ type: 'pictureChange', ...delta });
    for (const deliver of clients) deliver(frame);
  }

  function flush() {
    if (!pending.length || !compare) return;
    const id = pending.length === 1 && reportedAsset(pending[0]);
    pending = [];
    const asset = id && reader.asset(id);
    const delta = compare(asset ? { assets: [asset] } : reader.snapshot());
    if (!delta) return;
    send(undefined, delta);
    // Assets, Tasks and queues have fixed ownership and are never removed during a Run.
    const scoped = new Map<GatewayId, Changes>();
    for (const name of ['assets', 'tasks', 'taskQueues'] as const) {
      for (const row of delta.changed[name] ?? []) {
        const key = pictureRecordKey(name, row);
        const gateway = key && reader.owner(name, key);
        if (!gateway || !listeners.has(gateway)) continue;
        const update: Changes = scoped.get(gateway) ?? { changed: {}, removed: {} };
        (update.changed[name] ??= []).push(row);
        scoped.set(gateway, update);
      }
    }
    for (const [gateway, update] of scoped) send(gateway, update);
  }

  return {
    committed(events: readonly object[]) {
      if (!compare) return;
      // Core appends before updating its views. Read after the synchronous mutation completes.
      if (!pending.length) queueMicrotask(flush);
      pending.push(...events);
    },
    subscribe(scope: Audience, sendSnapshot: Deliver, deliver: Deliver) {
      // Recording gateway contact during upgrade may itself have changed the Picture.
      flush();
      const snapshot = reader.snapshot(scope);
      if (!compare) {
        compare = pictureChanges();
        compare(scope ? reader.snapshot() : snapshot);
      }
      sendSnapshot(JSON.stringify({ type: 'picture', ...snapshot }));
      const clients = listeners.get(scope) ?? new Set<Deliver>();
      clients.add(deliver);
      listeners.set(scope, clients);
      return () => {
        clients.delete(deliver);
        if (!clients.size) listeners.delete(scope);
        if (!listeners.size) {
          compare = undefined;
          pending = [];
        }
      };
    }
  };
}
