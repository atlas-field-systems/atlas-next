import type { Route } from './routing.ts';
import { validate } from '@atlas/protocol';

interface Asset {
  assetId: string;
  description: { reports: string[]; settings: string[]; commands: string[] };
  reports: { position?: unknown; battery?: unknown; settings?: Record<string, unknown> };
}

export class AssetPicture {
  private readonly assets = new Map<string, { asset: Asset; gateway: string }>();

  register(assetId: string, description: Asset['description'], gateway: string) {
    this.assets.set(assetId, { gateway, asset: { assetId, description, reports: {} } });
  }

  get(assetId: string) {
    return this.assets.get(assetId)?.asset;
  }

  snapshot() {
    return { assets: Array.from(this.assets.values(), entry => entry.asset) };
  }

  report(assetId: string, gateway: string, kind: string, payload: unknown, append: (event: object) => void) {
    const entry = this.assets.get(assetId);
    if (!entry) return { status: 404, body: { error: 'Unknown Asset' } };
    if (entry.gateway !== gateway) return { status: 403, body: { error: 'Asset belongs to another gateway' } };
    const { asset } = entry;
    if (!asset.description.reports.includes(kind) || (kind !== 'setting' && kind !== 'position' && kind !== 'battery' && kind !== 'observation')) {
      return { status: 400, body: { error: 'Unsupported report kind' } };
    }
    const reasons = validate(kind, payload);
    if (reasons.length) return { status: 400, body: { reasons } };
    const event = { type: 'report', assetId, kind, payload };
    if (kind === 'observation') {
      append(event);
    } else if (kind === 'setting') {
      if (!payload || typeof payload !== 'object' || !('name' in payload) || typeof payload.name !== 'string' ||
          !asset.description.settings.includes(payload.name) || !('value' in payload)) {
        return { status: 400, body: { error: 'Undeclared Asset setting' } };
      }
      append(event);
      asset.reports.settings = { ...asset.reports.settings, [payload.name]: payload.value };
    } else {
      append(event);
      asset.reports[kind] = payload;
    }
    return { status: 201, body: {} };
  }
}

export function reportRoutes(picture: AssetPicture): Route[] {
  return [
    { method: 'GET', path: /^\/picture$/, handle: ({ reply }) => reply(200, picture.snapshot()) },
    { method: 'POST', path: /^\/assets\/([^/]+)\/reports\/([^/]+)$/,
      handle: ({ apiKey, append, reply, withJson }, [, asset, kind]) => withJson(body => {
        const result = picture.report(asset, apiKey, kind, body, append);
        reply(result.status, result.body);
      }) }
  ];
}
