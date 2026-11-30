import type { Route } from '../http/routing.ts';
import { versionMismatch } from '../http/version.ts';

import { randomUUID } from 'node:crypto';
import { validate } from '@atlas/protocol';
import type { AssetPicture } from './reports.ts';
import type { GatewayContact } from './contact.ts';

export function registrationRoutes(picture: AssetPicture, contact: GatewayContact): Route[] {
  return [{
    method: 'POST', path: /^\/gateways\/registrations$/,
    handle({ gatewayId, reply }) {
      if (gatewayId) return reply(200, { gatewayId });
      reply(201, { gatewayId: contact.register() });
    }
  }, {
    gatewayWrite: 'registration', method: 'POST', path: /^\/registrations$/,
    checkHeaders({ req }) {
      const mismatch = versionMismatch('Asset', req.headers['atlas-asset-protocol-version']);
      if (mismatch) return { status: 409, body: mismatch };
    },
    handle({ requireGateway, append, reply, withJson }) {
      const gatewayId = requireGateway();
      return withJson(registration => {
        if (registration && typeof registration === 'object' && 'assetId' in registration) {
          const { assetId } = registration;
          if (typeof assetId !== 'string' || Object.keys(registration).length !== 1) {
            return reply(400, { reasons: ['Re-presentation requires only the known Asset ID'] });
          }
          // The Fieldlink judges Asset contact (D20), so re-presenting leaves it as last reported.
          if (!picture.get(assetId)) return reply(404, { error: 'Unknown Asset' });
          if (picture.gatewayFor(assetId) !== gatewayId) return reply(403, { error: 'Asset belongs to another gateway' });
          return reply(200, { assetId });
        }
        const reasons = validate('registration', registration);
        if (reasons.length || typeof registration !== 'object' || registration === null) return reply(400, { reasons });
        const assetId = randomUUID();
        // The registration schema checks the Asset description at runtime. TypeScript cannot infer its shape from the error list.
        const { description } = registration as { description: Parameters<AssetPicture['register']>[1] };
        picture.register(assetId, description, gatewayId, append);
        reply(201, { assetId });
      });
    }
  }];
}
