import type { GatewayContact, GatewayId } from '../assets/contact.ts';
import type { Assets } from '../assets/assets.ts';
import type { Tasks } from '../tasks/tasks.ts';
import type { objectRoutes } from '../http/objects.ts';
import type { geoFeatureRoutes } from '../map/geo-features.ts';
import type { Observations } from '../observations/observations.ts';
import { pictureCollections, pictureRecordKey, type PictureCollection } from '../../../shared/picture-replica.ts';

export function pictureReader(contact: GatewayContact, assets: Assets, tasks: Tasks, observations: Observations,
  features: ReturnType<typeof geoFeatureRoutes>, objects: ReturnType<typeof objectRoutes>) {
  return (gatewayId?: GatewayId) => {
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
  };
}

export type PictureReader = ReturnType<typeof pictureReader>;

// Observations, geo features and Objects are stored as immutable records. Compare those
// by identity so a battery report never serializes the run's entire Observation history.
// Derived views are recreated and may contain mutable reports, so compare their wire values.
export function pictureChanges() {
  const previous = new Map<PictureCollection, Map<string, object | string>>();
  return (picture: Record<PictureCollection, readonly object[]>) => {
    const changed: Partial<Record<PictureCollection, object[]>> = {};
    const removed: Partial<Record<PictureCollection, string[]>> = {};
    for (const name of pictureCollections) {
      const immutable = name === 'observations' || name === 'geoFeatures' || name === 'objects';
      const before = previous.get(name) ?? new Map<string, object | string>();
      const next = new Map<string, object | string>();
      for (const row of picture[name]) {
        const id = pictureRecordKey(name, row);
        if (id === undefined) throw new Error('Missing Picture record ID in ' + name);
        const value = immutable ? row : JSON.stringify(row);
        if (before.get(id) !== value) (changed[name] ??= []).push(row);
        next.set(id, value);
        before.delete(id);
      }
      if (before.size) removed[name] = [...before.keys()];
      previous.set(name, next);
    }
    if (Object.keys(changed).length || Object.keys(removed).length) return { changed, removed };
  };
}
