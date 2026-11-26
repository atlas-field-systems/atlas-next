import type { Route } from './routing.ts';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { validate } from '@atlas/protocol';

export function geoFeatures(append: (event: object) => void) {
  const active = new Set<string>();
  return async (req: IncomingMessage, reply: (status: number, body: unknown) => void) => {
    const match = /^\/geo-features(?:\/([^/?]+))?$/.exec(req.url ?? '');
    if (!match) return reply(404, {});
    const id = match[1];
    if (id ? req.method !== 'PUT' && req.method !== 'DELETE' : req.method !== 'POST') return reply(405, {});
    let geometry: unknown = null;
    if (req.method !== 'DELETE') {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        const bytes = Buffer.from(chunk);
        size += bytes.length;
        if (size > 1024 * 1024) return reply(413, {});
        chunks.push(bytes);
      }
      try { geometry = JSON.parse(Buffer.concat(chunks).toString()); }
      catch { return reply(400, { reasons: ['Invalid JSON'] }); }
      if (geometry === null) return reply(400, { reasons: ['Geometry required'] });
    }
    if (id && !active.has(id)) return reply(404, {});
    const featureId = id ?? randomUUID();
    const event = { type: 'geoFeature', featureId, geometry };
    const reasons = validate('geoFeature', event);
    if (reasons.length) return reply(400, { reasons });
    append(event);
    if (geometry === null) active.delete(featureId);
    else active.add(featureId);
    reply(id ? 204 : 201, { featureId });
  };
}

export function geoFeatureRoutes(append: (event: object) => void): Route[] {
  const handleGeoFeature = geoFeatures(append);
  return [{
    path: /^\/geo-features(?:[/?]|$)/,
    async handle({ req, reply }) {
      try { await handleGeoFeature(req, reply); }
      catch { reply(500, { error: 'Could not record geo feature' }); }
    }
  }];
}
