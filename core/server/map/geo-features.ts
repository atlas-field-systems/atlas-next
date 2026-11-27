import type { Route } from '../http/routing.ts';
import { randomUUID } from 'node:crypto';
import { validate } from '@atlas/protocol';

interface GeoFeature {
  type: 'geoFeature';
  featureId: string;
  geometry: unknown;
}

export function geoFeatureRoutes(append: (event: object) => void): { routes: Route[]; geoFeatures: ReadonlyMap<string, GeoFeature> } {
  const geoFeatures = new Map<string, GeoFeature>();
  const routes: Route[] = [{
    path: /^\/geo-features(?:\/([^/?]+))?$/,
    handle({ req, reply, withJson }, [, id]) {
      if (id ? req.method !== 'PUT' && req.method !== 'DELETE' : req.method !== 'POST') return reply(405, {});
      function record(geometry: unknown) {
        if (id && !geoFeatures.has(id)) return reply(404, {});
        const featureId = id ?? randomUUID();
        const event: GeoFeature = { type: 'geoFeature', featureId, geometry };
        const reasons = validate('geoFeature', event);
        if (reasons.length) return reply(400, { reasons });
        append(event);
        if (geometry === null) geoFeatures.delete(featureId);
        else geoFeatures.set(featureId, event);
        if (id) return reply(204, undefined);
        reply(201, { featureId });
      }
      if (req.method === 'DELETE') return record(null);
      return withJson(geometry => {
        if (geometry === null) return reply(400, { reasons: ['Geometry required'] });
        record(geometry);
      });
    }
  }];
  return { routes, geoFeatures };
}
