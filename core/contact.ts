import { randomUUID } from 'node:crypto';

interface Gateway {
  gatewayId: string;
  inContact: boolean;
  timer?: NodeJS.Timeout;
}

export class GatewayContact {
  private readonly gateways = new Map<string, Gateway>();
  private readonly timeoutMs: number;
  private readonly append: (event: object) => void;

  private readonly diagnostic: (error: unknown) => void;

  constructor(timeoutMs: number, append: (event: object) => void, diagnostic: (error: unknown) => void) {
    this.diagnostic = diagnostic;
    this.timeoutMs = timeoutMs;
    this.append = append;
  }

  idForRegistration(key: string) {
    return this.gateways.get(key)?.gatewayId ?? randomUUID();
  }

  register(key: string, gatewayId: string) {
    const gateway = this.gateways.get(key) ?? { gatewayId, inContact: false };
    this.gateways.set(key, gateway);
    this.heard(key);
    return gateway;
  }

  heard(key: string) {
    const gateway = this.gateways.get(key);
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

  snapshot() {
    return Array.from(this.gateways.values(), ({ gatewayId, inContact }) => ({ gatewayId, inContact }));
  }

  close() {
    for (const gateway of this.gateways.values()) clearTimeout(gateway.timer);
  }
}
