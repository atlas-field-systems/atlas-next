import type { GatewayContact, GatewayId } from '../assets/contact.ts';
import type { AssetPicture } from '../assets/reports.ts';
import type { Tasks } from '../tasks/tasks.ts';
import type { objectRoutes } from '../http/objects.ts';
import type { geoFeatureRoutes } from '../map/geo-features.ts';
import type { Observations } from '../observations/observations.ts';

export function pictureReader(contact: GatewayContact, picture: AssetPicture, tasks: Tasks, observations: Observations,
  features: ReturnType<typeof geoFeatureRoutes>, objects: ReturnType<typeof objectRoutes>) {
  return (gatewayId?: GatewayId) => {
    const visible = (assetId: string) => !gatewayId || picture.gatewayFor(assetId) === gatewayId;
    return {
      gateways: gatewayId ? [] : contact.snapshot(),
      assets: picture.assetViews().filter(row => visible(row.assetId)),
      tasks: tasks.list().filter(row => visible(row.task.assetId)),
      taskQueues: tasks.listQueues().filter(row => visible(row.assetId)),
      observations: gatewayId ? [] : Array.from(observations.records.values()),
      geoFeatures: gatewayId ? [] : Array.from(features.geoFeatures.values()),
      objects: gatewayId ? [] : Array.from(objects.objects.values())
    };
  };
}

export type PictureReader = ReturnType<typeof pictureReader>;
type Picture = ReturnType<PictureReader>;
type Collection = keyof Picture;

// Observations, geo features and Objects are stored as immutable records. Compare those
// by identity so a battery report never serializes the run's entire Observation history.
// Derived views are recreated and may contain mutable reports, so compare their wire values.
export function pictureChanges() {
  const previous = new Map<Collection, Map<string, object | string>>();
  return (picture: Picture) => {
    const changed: Partial<Record<Collection, object[]>> = {};
    const removed: Partial<Record<Collection, string[]>> = {};
    function compare<T extends object>(name: Collection, rows: T[], key: (row: T) => string, immutable = false) {
      const before = previous.get(name) ?? new Map<string, object | string>();
      const next = new Map<string, object | string>();
      for (const row of rows) {
        const id = key(row);
        const value = immutable ? row : JSON.stringify(row);
        if (before.get(id) !== value) (changed[name] ??= []).push(row);
        next.set(id, value);
        before.delete(id);
      }
      if (before.size) removed[name] = [...before.keys()];
      previous.set(name, next);
    }
    compare('gateways', picture.gateways, row => row.gatewayId);
    compare('assets', picture.assets, row => row.assetId);
    compare('tasks', picture.tasks, row => row.task.taskId);
    compare('taskQueues', picture.taskQueues, row => row.assetId);
    compare('observations', picture.observations, row => row.observationId, true);
    compare('geoFeatures', picture.geoFeatures, row => row.featureId, true);
    compare('objects', picture.objects, row => row.objectId, true);
    if (Object.keys(changed).length || Object.keys(removed).length) return { changed, removed };
  };
}
