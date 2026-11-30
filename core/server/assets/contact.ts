import { randomUUID } from 'node:crypto';
import { readRoutes, type Route } from '../http/routing.ts';

export type GatewayId = ReturnType<typeof randomUUID>;

interface Gateway {
  gatewayId: GatewayId;
  inContact: boolean;
  timer?: NodeJS.Timeout;
}

function publicGateway({ gatewayId, inContact }: Gateway) {
  return { gatewayId, inContact };
}

export class GatewayContact {
  private readonly gateways = new Map<string, Gateway>();
  private readonly timeoutMs: number;
  private readonly append: (...events: object[]) => void;

  private readonly diagnostic: (error: unknown) => void;

  constructor(timeoutMs: number, append: (...events: object[]) => void, diagnostic: (error: unknown) => void) {
    this.diagnostic = diagnostic;
    this.timeoutMs = timeoutMs;
    this.append = append;
  }

  identify(header: string | string[] | undefined) {
    if (typeof header === 'string') return this.gateways.get(header)?.gatewayId;
  }

  private register() {
    const gatewayId = randomUUID();
    this.append({ type: 'gatewayRegistration', gatewayId }, { type: 'gatewayContact', gatewayId, inContact: true });
    this.gateways.set(gatewayId, { gatewayId, inContact: true });
    this.heard(gatewayId);
    return gatewayId;
  }

  heard(gatewayId: GatewayId) {
    const gateway = this.gateways.get(gatewayId);
    if (!gateway) return;
    if (!gateway.inContact) this.change(gateway, true);
    if (gateway.timer) gateway.timer.refresh();
    else gateway.timer = setTimeout(() => {
      try { this.change(gateway, false); }
      catch (error) {
        gateway.timer?.refresh();
        try { this.diagnostic(error); } catch { /* Retry even if both logs are unavailable. */ }
      }
    }, this.timeoutMs).unref();
  }

  private change(gateway: Gateway, inContact: boolean) {
    this.append({ type: 'gatewayContact', gatewayId: gateway.gatewayId, inContact });
    gateway.inContact = inContact;
  }

  get(gatewayId: string) {
    const gateway = this.gateways.get(gatewayId);
    if (gateway) return publicGateway(gateway);
  }

  snapshot() {
    return Array.from(this.gateways.values(), publicGateway);
  }

  close() {
    for (const gateway of this.gateways.values()) clearTimeout(gateway.timer);
  }

  readonly routes: Route[] = [
    ...readRoutes('/gateways', () => this.gateways.keys(), id => this.get(id)),
    { method: 'POST', path: /^\/gateways\/registrations$/,
      handle: ({ gatewayId, reply }) => {
        if (gatewayId) return reply(200, { gatewayId });
        reply(201, { gatewayId: this.register() });
      } }
  ];
}
