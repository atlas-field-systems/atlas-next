import type { IssueId } from '../ids.ts';
import type { GatewayContact, GatewayId } from './contact.ts';
import { readRoutes, type Context, type Route } from '../http/routing.ts';
import { versionMismatch } from '../http/version.ts';
import type { Observations } from '../observations/observations.ts';
import { commandAvailabilityErrors, isAssetRegistration, validate, validateAssetReport, validationErrors,
  type AssetRegistration } from '@atlas/protocol';

// Kinds stored as sent, one latest payload each. Derived from Protocol's check, so a new value kind there is stored here too.
type ValueReportKind = Exclude<Extract<ReturnType<typeof validateAssetReport>, { kind: string }>['kind'],
  'contact' | 'commandAvailability' | 'observation' | 'setting'>;

interface AssetRecord extends AssetRegistration {
  assetId: string;
  reports: Partial<Record<ValueReportKind, unknown>> & { settings?: Record<string, unknown> };
}

interface AssetEntry {
  asset: AssetRecord;
  gatewayId: GatewayId;
  reportedContact: boolean | null;
  requestedPause?: Readonly<{ name: 'pause'; value: boolean }>;
}

export class Assets {
  private readonly assets = new Map<string, AssetEntry>();
  private readonly contact: GatewayContact;
  private readonly observations: Observations;
  private readonly append: Context['append'];
  private readonly issueId: IssueId;

  constructor(contact: GatewayContact, observations: Observations, append: Context['append'], issueId: IssueId) {
    this.contact = contact;
    this.observations = observations;
    this.append = append;
    this.issueId = issueId;
  }

  gatewayFor(assetId: string) {
    return this.assets.get(assetId)?.gatewayId;
  }

  has(assetId: string) {
    return this.assets.has(assetId);
  }

  supportsCommand(assetId: string, name: string) {
    return this.assets.get(assetId)?.asset.description.commands.includes(name);
  }

  isAvailable(assetId: string, name: string) {
    return this.assets.get(assetId)?.asset.availableCommands.includes(name);
  }

  requestedSettingsFor(assetId: string) {
    const pause = this.assets.get(assetId)?.requestedPause;
    return pause ? [pause] : [];
  }

  inContact(assetId: string) {
    const entry = this.assets.get(assetId);
    if (!entry) return null;
    return this.contact.get(entry.gatewayId)?.inContact ? entry.reportedContact : false;
  }

  ids() {
    return this.assets.keys();
  }

  private get(assetId: string) {
    const entry = this.assets.get(assetId);
    if (entry) return this.view(entry);
  }

  list() {
    return Array.from(this.assets.values(), entry => this.view(entry));
  }

  private view({ asset, gatewayId, requestedPause: pause }: AssetEntry) {
    const requestedSettings = pause === undefined ? [] : [
      { ...pause, awaitingAsset: asset.reports.settings?.pause !== pause.value }
    ];
    return { ...asset, gatewayId, inContact: this.inContact(asset.assetId), requestedSettings };
  }

  private register(gatewayId: GatewayId, registration: unknown, reply: Context['reply']) {
    if (registration && typeof registration === 'object' && 'assetId' in registration) {
      const { assetId } = registration;
      if (typeof assetId !== 'string' || Object.keys(registration).length !== 1) {
        return reply(400, { reasons: ['Re-presentation requires only the known Asset ID'] });
      }
      const owner = this.gatewayFor(assetId);
      if (!owner) return reply(404, { error: 'Unknown Asset' });
      if (owner !== gatewayId) return reply(403, { error: 'Asset belongs to another gateway' });
      // The Fieldlink judges contact (D20). Re-presentation leaves it as last reported.
      return reply(200, { assetId });
    }
    if (!isAssetRegistration(registration)) return reply(400, { reasons: validationErrors(isAssetRegistration) });
    const reasons = commandAvailabilityErrors(registration.description, registration);
    if (reasons.length) return reply(400, { reasons });
    const assetId = this.issueId('A');
    this.append({ type: 'registration', assetId, ...registration, gatewayId });
    this.assets.set(assetId, { gatewayId, reportedContact: null, asset: { assetId, ...registration, reports: {} } });
    reply(201, { assetId });
  }

  private requestSetting(assetId: string, body: unknown, reply: Context['reply']) {
    const entry = this.assets.get(assetId);
    if (!entry) return reply(404, {});
    const report = validateAssetReport(entry.asset.description, 'setting', body);
    if ('reasons' in report) return reply(400, report);
    if ('error' in report && report.error === 'Unsupported report kind') {
      // Protocol checks the report declaration before it checks the payload.
      const reasons = validate('setting', body);
      if (reasons.length) return reply(400, { reasons });
    }
    if (!('kind' in report) || report.kind !== 'setting') return reply(400, { error: 'Unsupported Asset setting' });
    this.append({ type: 'settingRequested', assetId, payload: report.payload });
    entry.requestedPause = report.payload;
    reply(202, {});
  }

  private async report(assetId: string, gatewayId: GatewayId, reportKind: string, body: unknown, reply: Context['reply'], requireKey: Context['requireKey']) {
    const entry = this.assets.get(assetId);
    if (!entry) return reply(404, { error: 'Unknown Asset' });
    if (entry.gatewayId !== gatewayId) return reply(403, { error: 'Asset belongs to another gateway' });
    const { asset } = entry;
    const report = validateAssetReport(asset.description, reportKind, body);
    if (!('kind' in report)) return reply(400, report);
    const { kind, payload } = report;
    if (kind === 'observation') {
      const result = await this.observations.record({ assetId }, payload, requireKey);
      return reply(result.status, result.body);
    }
    this.append({ type: 'report', assetId, kind, payload });
    switch (kind) {
      case 'contact': entry.reportedContact = payload.inContact; break;
      case 'commandAvailability': asset.availableCommands = payload.availableCommands; break;
      case 'setting': asset.reports.settings = { ...asset.reports.settings, [payload.name]: payload.value }; break;
      default: asset.reports[kind] = payload;
    }
    reply(201, {});
  }

  readonly routes: Route[] = [
    ...readRoutes('/assets', () => this.ids(), id => this.get(id)),
    { gatewayWrite: 'registration', method: 'POST', path: /^\/registrations$/,
      checkHeaders({ req }) {
        const mismatch = versionMismatch('Asset', req.headers['atlas-asset-protocol-version']);
        if (mismatch) return { status: 409, body: mismatch };
      },
      handle: ({ requireGateway, reply, withJson }) => {
        const gatewayId = requireGateway();
        return withJson(body => this.register(gatewayId, body, reply));
      } },
    { method: 'POST', path: /^\/assets\/([^/]+)\/settings$/,
      handle: ({ reply, withJson }, [, assetId]) => withJson(body => this.requestSetting(assetId, body, reply)) },
    { gatewayWrite: 'queued', method: 'POST', path: /^\/assets\/([^/]+)\/reports\/([^/]+)$/,
      handle: ({ requireGateway, requireKey, reply, withJson }, [, assetId, kind]) => {
        const gatewayId = requireGateway();
        return withJson(body => this.report(assetId, gatewayId, kind, body, reply, requireKey));
      } }
  ];
}
