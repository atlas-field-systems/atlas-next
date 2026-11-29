import { randomUUID } from 'node:crypto';
import { isObservation, validationErrors, type ObservationPayload } from '@atlas/protocol';

type Maker = { assetId: string; pluginId?: never } | { pluginId: string; assetId?: never };
type Observation = Readonly<Maker & { observationId: string; payload: ObservationPayload }>;

export class Observations {
  private readonly stored = new Map<string, Observation>();
  readonly records: ReadonlyMap<string, Observation> = this.stored;
  private readonly visible = new Map<string, Observation>();
  picture() { return Array.from(this.visible.values()); }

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
