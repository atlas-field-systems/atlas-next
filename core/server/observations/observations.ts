import type { Route } from '../http/routing.ts';
import { randomUUID } from 'node:crypto';
import { isObservation, isObservationArea, validationErrors, type ObservationArea, type ObservationIndexFields } from '@atlas/protocol';
import { computeObservationArea } from './area.ts';
import type { HeightLookup } from './area-geometry.ts';

type Maker = { assetId: string; pluginId?: never } | { pluginId: string; assetId?: never };
type Observation = Readonly<Maker & { observationId: string; payload: ObservationIndexFields; area?: ObservationArea }>;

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
  private readonly lookupHeights: HeightLookup;

  constructor(append: (event: object) => void, lookupHeights: HeightLookup) {
    this.append = append;
    this.lookupHeights = lookupHeights;
  }

  async record(maker: Maker, payload: unknown, reauthorize: () => void) {
    if (!isObservation(payload)) return { status: 400, body: { reasons: validationErrors(isObservation) } };
    if (payload.threadId !== undefined && !payload.threadId.startsWith((maker.assetId ?? maker.pluginId) + '.')) {
      return { status: 400, body: { reasons: ['Observation thread ID must start with its maker ID'] } };
    }

    // Compute the derived ground area once on ingest (D307) before appending the raw event.
    const computed = await computeObservationArea(payload.measurement, this.lookupHeights);
    const area = computed && isObservationArea(computed) ? computed : undefined;
    reauthorize();

    const observationId = randomUUID();
    this.append({ type: 'report', kind: 'observation', ...maker, payload, observationId });
    const observation: Observation = area ? { ...maker, payload, observationId, area } : { ...maker, payload, observationId };
    this.stored.set(observation.observationId, observation);
    const key = payload.threadId === undefined ? observation.observationId :
      JSON.stringify([maker.assetId, maker.pluginId, payload.threadId]);
    const current = this.visible.get(key);
    if (!current || current.payload.observedAt < payload.observedAt) this.visible.set(key, observation);
    return { status: 201, body: { observationId: observation.observationId } };
  }
}
