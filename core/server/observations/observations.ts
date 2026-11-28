import { randomUUID } from 'node:crypto';
import { validate } from '@atlas/protocol';

type Maker = { assetId: string; pluginId?: never } | { pluginId: string; assetId?: never };
type Observation = Readonly<Maker & { observationId: string; payload: unknown }>;

export class Observations {
  private readonly stored = new Map<string, Observation>();
  readonly records: ReadonlyMap<string, Observation> = this.stored;
  private readonly append: (event: object) => void;

  constructor(append: (event: object) => void) { this.append = append; }

  record(maker: Maker, payload: unknown) {
    const reasons = validate('observation', payload);
    if (reasons.length) return { status: 400, body: { reasons } };

    const observation = { ...maker, payload, observationId: randomUUID() };
    this.append({ type: 'report', kind: 'observation', ...observation });
    this.stored.set(observation.observationId, observation);
    return { status: 201, body: { observationId: observation.observationId } };
  }
}
