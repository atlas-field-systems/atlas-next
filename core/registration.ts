import type { Route } from './routing.ts';

import { randomUUID } from 'node:crypto';
import { validate } from '@atlas/protocol';
import type { AssetPicture } from './reports.ts';
import type { GatewayContact } from './contact.ts';

export function registrationRoutes(picture: AssetPicture, contact: GatewayContact): Route[] {
  return [{
    method: 'POST', path: /^\/gateways\/registrations$/,
    handle({ apiKey, append, reply }) {
      const gatewayId = contact.idForRegistration(apiKey);
      append({ type: 'gatewayRegistration', gatewayId });
      contact.register(apiKey, gatewayId);
      reply(201, { gatewayId });
    }
  }, {
    method: 'POST', path: /^\/registrations$/,
    handle({ req, apiKey, append, reply, versionMismatch, withJson }) {
      const mismatch = versionMismatch('Asset', req.headers['atlas-asset-protocol-version']);
      if (mismatch) return reply(409, mismatch);
      return withJson(registration => {
        if (registration && typeof registration === 'object' && 'assetId' in registration) {
          const { assetId } = registration;
          if (typeof assetId !== 'string' || Object.keys(registration).length !== 1) {
            return reply(400, { reasons: ['Re-presentation requires only the known Asset ID'] });
          }
          const contact = picture.report(assetId, apiKey, 'contact', { inContact: true }, append);
          if (contact.status !== 201) return reply(contact.status, contact.body);
          return reply(200, { assetId });
        }
        const reasons = validate('registration', registration);
        if (reasons.length || typeof registration !== 'object' || registration === null) return reply(400, { reasons });
        const assetId = randomUUID();
        // The Protocol validator checked the full description before the event was accepted.
        const { description } = registration as { description: Parameters<AssetPicture['register']>[1] };
        picture.register(assetId, description, apiKey, append);
        reply(201, { assetId });
      });
    }
  }];
}
