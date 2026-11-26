import type { GatewayContact } from './contact.ts';
import type { Route } from './routing.ts';
import { validate } from '@atlas/protocol';

interface Asset {
  assetId: string;
  description: { reports: string[]; settings: string[]; commands: string[] };
  reports: { position?: unknown; battery?: unknown; settings?: Record<string, unknown> };
}

export class AssetPicture {
  private readonly contact: GatewayContact;

  constructor(contact: GatewayContact) { this.contact = contact; }

  private readonly assets = new Map<string, { asset: Asset; gateway: string; link: ReturnType<GatewayContact['register']>; reportedContact: boolean | null }>();

  register(assetId: string, description: Asset['description'], gateway: string, append: (event: object) => void) {
    const gatewayId = this.contact.idForRegistration(gateway);
    append({ type: 'registration', assetId, description, gatewayId });
    const link = this.contact.register(gateway, gatewayId);
    this.assets.set(assetId, { gateway, link, reportedContact: null, asset: { assetId, description, reports: {} } });
  }

  get(assetId: string) {
    return this.assets.get(assetId)?.asset;
  }

  heardFromAsset(assetId: string) {
    const entry = this.assets.get(assetId);
    if (entry?.reportedContact === false) entry.reportedContact = true;
  }

  gatewayFor(assetId: string) {
    return this.assets.get(assetId)?.gateway;
  }

  inContact(assetId: string) {
    const entry = this.assets.get(assetId);
    if (!entry) return null;
    return entry.link.inContact ? entry.reportedContact : false;
  }

  snapshot() {
    return { gateways: this.contact.snapshot(), assets: Array.from(this.assets.values(), entry => ({
      ...entry.asset, gatewayId: entry.link.gatewayId, inContact: this.inContact(entry.asset.assetId)
    })) };
  }

  report(assetId: string, gateway: string, kind: string, payload: unknown, append: (event: object) => void) {
    const entry = this.assets.get(assetId);
    if (!entry) return { status: 404, body: { error: 'Unknown Asset' } };
    if (entry.gateway !== gateway) return { status: 403, body: { error: 'Asset belongs to another gateway' } };
    const { asset } = entry;
    if (kind === 'contact') {
      const reasons = validate('contact', payload);
      if (reasons.length || !payload || typeof payload !== 'object' || !('inContact' in payload) ||
          typeof payload.inContact !== 'boolean') return { status: 400, body: { reasons } };
      append({ type: 'report', assetId, kind, payload });
      entry.reportedContact = payload.inContact;
      return { status: 201, body: {} };
    }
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
    this.heardFromAsset(assetId);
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
