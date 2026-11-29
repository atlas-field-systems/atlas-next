import type { Route } from '../http/routing.ts';
import { randomUUID } from 'node:crypto';
import { isObservation, validationErrors, type ObservationIndexFields } from '@atlas/protocol';

type Maker = { assetId: string; pluginId?: never } | { pluginId: string; assetId?: never };
type Observation = Readonly<Maker & { observationId: string; payload: ObservationIndexFields }>;

export class Observations {
  private readonly stored = new Map<string, Observation>();
  readonly records: ReadonlyMap<string, Observation> = this.stored;
  private readonly visible = new Map<string, Observation>();
  picture() { return Array.from(this.visible.values()); }

  private history(maker: Maker, threadId: string) {
    const rows = Array.from(this.stored.values()).filter(record =>
      record.assetId === maker.assetId && record.pluginId === maker.pluginId && record.payload.threadId === threadId);
    return rows.sort((a, b) => a.payload.observedAt.localeCompare(b.payload.observedAt));
  }

  readonly memberHistoryRoute: Route = {
    method: 'GET', path: /^\/observations\/([^/?]+)\/history$/, handle: ({ reply }, [, id]) => {
      const member = this.stored.get(id);
      if (!member) return reply(404, {});
      reply(200, member.payload.threadId === undefined ? [] : this.history(member, member.payload.threadId));
    }
  };

  readonly historyRoute: Route = {
    method: 'GET', path: /^\/observations\/history(?:\?(.*))?$/, handle: ({ reply }, [, query]) => {
      const params = new URLSearchParams(query);
      const asset = params.getAll('assetId');
      const plugin = params.getAll('pluginId');
      const thread = params.getAll('threadId');
      if (asset.length + plugin.length !== 1 || !(asset[0] || plugin[0]) || thread.length !== 1 || !thread[0]) {
        return reply(400, { error: 'Supply one assetId or pluginId and one threadId' });
      }
      reply(200, this.history(asset.length ? { assetId: asset[0] } : { pluginId: plugin[0] }, thread[0]));
    }
  };

  private readonly append: (event: object) => void;

  constructor(append: (event: object) => void) { this.append = append; }

  record(maker: Maker, payload: unknown) {
    if (!isObservation(payload)) return { status: 400, body: { reasons: validationErrors(isObservation) } };

    const observation = { ...maker, payload, observationId: randomUUID() };
    this.append({ type: 'report', kind: 'observation', ...observation });
    this.stored.set(observation.observationId, observation);
    const key = payload.threadId === undefined ? observation.observationId :
      JSON.stringify([maker.assetId, maker.pluginId, payload.threadId]);
    const current = this.visible.get(key);
    if (!current || current.payload.observedAt < payload.observedAt) this.visible.set(key, observation);
    return { status: 201, body: { observationId: observation.observationId } };
  }
}
