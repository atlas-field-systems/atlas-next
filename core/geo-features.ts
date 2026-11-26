import type { Route } from './routing.ts';
import { randomUUID } from 'node:crypto';
import { validate } from '@atlas/protocol';

export function geoFeatureRoutes(append: (event: object) => void): Route[] {
  const active = new Set<string>();
  return [{
    path: /^\/geo-features(?:\/([^/?]+))?$/,
    handle({ req, reply, withJson }, [, id]) {
      if (id ? req.method !== 'PUT' && req.method !== 'DELETE' : req.method !== 'POST') return reply(405, {});
      function record(geometry: unknown) {
        if (id && !active.has(id)) return reply(404, {});
        const featureId = id ?? randomUUID();
        const event = { type: 'geoFeature', featureId, geometry };
        const reasons = validate('geoFeature', event);
        if (reasons.length) return reply(400, { reasons });
        append(event);
        if (geometry === null) active.delete(featureId);
        else active.add(featureId);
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
}
