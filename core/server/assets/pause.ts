import { validate } from '@atlas/protocol';
import type { AssetPicture } from './reports.ts';
import type { Route } from '../http/routing.ts';

export function pauseRoutes(picture: AssetPicture, stateChanged: (assetId: string) => void): Route[] {
  return [{ method: 'POST', path: /^\/assets\/([^/]+)\/settings$/,
    handle: ({ append, reply, withJson }, [, assetId]) => withJson(payload => {
      const asset = picture.get(assetId);
      if (!asset) return reply(404, {});
      const reasons = validate('setting', payload);
      if (reasons.length) return reply(400, { reasons });
      if (!payload || typeof payload !== 'object' || !('name' in payload) || payload.name !== 'pause' ||
          !('value' in payload) || typeof payload.value !== 'boolean' ||
          !asset.description.settings.includes('pause') || !asset.description.reports.includes('setting')) {
        return reply(400, { error: 'Unsupported Asset setting' });
      }
      append({ type: 'settingRequested', assetId, payload });
      if (picture.requestedPause.get(assetId) !== payload.value) {
        picture.requestedPause.set(assetId, payload.value);
        stateChanged(assetId);
      }
      reply(202, {});
    }) }];
}
