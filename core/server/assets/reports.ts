import type { GatewayContact, GatewayId } from './contact.ts';
import type { Route } from '../http/routing.ts';
import { randomUUID } from 'node:crypto';
import { validate } from '@atlas/protocol';

interface Asset {
  assetId: string;
  description: { type: string; reports: string[]; settings: string[]; commands: string[] };
  reports: { position?: unknown; battery?: unknown; settings?: Record<string, unknown> };
}

interface Observation {
  observationId: string;
  assetId: string;
  payload: unknown;
}

export class AssetPicture {
  private readonly observationRecords = new Map<string, Observation>();
  readonly observations: ReadonlyMap<string, Observation> = this.observationRecords;
  private readonly contact: GatewayContact;

  constructor(contact: GatewayContact) { this.contact = contact; }

  private readonly assets = new Map<string, { asset: Asset; gatewayId: GatewayId; reportedContact: boolean | null }>();

  register(assetId: string, description: Asset['description'], gatewayId: GatewayId, append: (event: object) => void) {
    append({ type: 'registration', assetId, description, gatewayId });
    this.assets.set(assetId, { gatewayId, reportedContact: null, asset: { assetId, description, reports: {} } });
  }

  readonly requestedPause = new Map<string, boolean>();

  get(assetId: string) {
    return this.assets.get(assetId)?.asset;
  }

  gatewayFor(assetId: string) {
    return this.assets.get(assetId)?.gatewayId;
  }

  inContact(assetId: string) {
    const entry = this.assets.get(assetId);
    if (!entry) return null;
    return this.contact.get(entry.gatewayId)?.inContact ? entry.reportedContact : false;
  }

  assetIds() {
    return this.assets.keys();
  }

  assetView(assetId: string) {
    const entry = this.assets.get(assetId);
    if (entry) return this.view(entry);
  }

  assetViews() {
    return Array.from(this.assets.values(), entry => this.view(entry));
  }

  private view({ asset, gatewayId }: { asset: Asset; gatewayId: GatewayId }) {
    const pause = this.requestedPause.get(asset.assetId);
    const requestedSettings = pause === undefined ? [] : [
      { name: 'pause', value: pause, awaitingAsset: asset.reports.settings?.pause !== pause }
    ];
    return { ...asset, gatewayId, inContact: this.inContact(asset.assetId), requestedSettings };
  }

  report(assetId: string, gatewayId: GatewayId, kind: string, payload: unknown, append: (event: object) => void) {
    const entry = this.assets.get(assetId);
    if (!entry) return { status: 404, body: { error: 'Unknown Asset' } };
    if (entry.gatewayId !== gatewayId) return { status: 403, body: { error: 'Asset belongs to another gateway' } };
    const { asset } = entry;
    // Every Asset's gateway reports its contact, so contact needs no declaration (D20).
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
      const observationEvent = { ...event, observationId: randomUUID() };
      append(observationEvent);
      const { type: _type, kind: _kind, ...observation } = observationEvent;
      this.observationRecords.set(observation.observationId, observation);
      return { status: 201, body: { observationId: observation.observationId } };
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
    { gatewayWrite: 'queued', method: 'POST', path: /^\/assets\/([^/]+)\/reports\/([^/]+)$/,
      handle: ({ requireGateway, append, reply, withJson }, [, asset, kind]) => {
        const gatewayId = requireGateway();
        return withJson(body => {
          const result = picture.report(asset, gatewayId, kind, body, append);
          reply(result.status, result.body);
        });
      } }
  ];
}
