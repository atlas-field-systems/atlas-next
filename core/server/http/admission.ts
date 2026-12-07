import type { IncomingHttpHeaders } from 'node:http';
import type { Accounts } from '../admin/accounts.ts';
import { apiKeyRoutes, fingerprint, type ApiKeys } from '../admin/api-keys.ts';
import type { GatewayContact, GatewayId } from '../assets/contact.ts';
import { createEventTickets } from '../events/event-tickets.ts';
import { versionMismatch } from './version.ts';

export interface Rejection {
  status: number;
  body: { error: string };
}

export class AdmissionError extends Error {
  readonly rejection: Rejection;

  constructor(rejection: Rejection) {
    super(rejection.body.error);
    this.rejection = rejection;
  }
}

// 'unknown' means Core could not read API keys or sessions to tell.
export type AdmissionStatus = 'active' | 'revoked' | 'unknown';

export interface AdmittedCaller {
  apiKeyId: string;
  gatewayId: GatewayId | undefined;
  recheck: () => AdmissionStatus;
  // Each door records contact once its own checks pass. Throws AdmissionError on a store fault.
  recordContact: () => void;
  requireKey: () => void;
}

type AdmissionResult = { kind: 'admitted'; caller: AdmittedCaller } | { kind: 'rejected'; rejection: Rejection };
type Recheck = { kind: 'heartbeat' | 'keysChanged' } | { kind: 'revoked'; apiKeyId: string };

const invalidKey = { status: 401, body: { error: 'Valid API key required' } };
const unavailable = { status: 503, body: { error: 'Try again shortly' } };

export function createAdmission({ keys, accounts, contact, open, diagnostic }: {
  keys: ApiKeys;
  accounts: Accounts;
  contact: GatewayContact;
  open: boolean;
  diagnostic: (message: string) => void;
}) {
  const tickets = createEventTickets(session => check('read Event ticket session', () => accounts.sessionActive(session)));
  const listeners = new Set<(reason: Recheck) => void>();
  const notify = (reason: Recheck) => {
    for (const listener of listeners) listener(reason);
  };
  let watcher: ReturnType<ApiKeys['watch']>;
  const openKeyId = fingerprint('open-run');
  const keyActive = (apiKeyId: string) => check('read API keys', () => open || keys.active(apiKeyId));
  const rejected = (rejection: Rejection): AdmissionResult => ({ kind: 'rejected', rejection });

  function check<T>(operation: string, read: () => T): T {
    try { return read(); }
    catch (error) {
      diagnostic('Admission could not ' + operation + ': ' + String(error));
      throw new AdmissionError(unavailable);
    }
  }

  // A second argument means the WebSocket door: only it may present an Event ticket (D381),
  // and it records contact itself after path, stream and cursor checks. HTTPS omits it,
  // so a successful admit records contact here.
  function admit(headers: IncomingHttpHeaders, token?: string | null): AdmissionResult {
    try {
      const ticket = typeof token === 'string' ? tickets.consume(token) : undefined;
      if (typeof token === 'string' && (!ticket || !keyActive(ticket.apiKeyId))) return rejected(invalidKey);
      const apiKeyId = ticket?.apiKeyId ?? check('read API keys', () => open ? openKeyId : keys.authenticate(headers.authorization));
      if (!apiKeyId) return rejected(invalidKey);
      const mismatch = versionMismatch('Program', headers['atlas-protocol-version'] ?? ticket?.version);
      if (mismatch) return rejected({ status: 409, body: mismatch });
      const header = headers['atlas-gateway-id'];
      const gatewayId = check('read gateway records', () => contact.identify(header));
      if (header !== undefined && !gatewayId) return rejected({ status: 404, body: { error: 'Unknown gateway' } });
      const recordContact = () => {
        if (gatewayId) check('record gateway contact', () => contact.heard(gatewayId));
      };
      if (token === undefined) recordContact();
      return { kind: 'admitted', caller: {
        apiKeyId, gatewayId, recordContact,
        recheck() {
          try {
            return keyActive(apiKeyId) && (!ticket || ticket.sessionActive()) ? 'active' : 'revoked';
          } catch (error) {
            if (!(error instanceof AdmissionError)) throw error;
            return 'unknown';
          }
        },
        requireKey() {
          if (!keyActive(apiKeyId)) {
            throw new AdmissionError({ status: 401, body: { error: 'API key revoked' } });
          }
        }
      } };
    } catch (error) {
      if (!(error instanceof AdmissionError)) throw error;
      return rejected(error.rejection);
    }
  }

  return {
    admit,
    routes: [tickets.route, ...apiKeyRoutes(keys, accounts, apiKeyId => notify({ kind: 'revoked', apiKeyId }))],
    heartbeat: () => notify({ kind: 'heartbeat' }),
    onRecheck(listener: (reason: Recheck) => void) { listeners.add(listener); },
    start() { watcher ??= keys.watch(() => notify({ kind: 'keysChanged' })); },
    close() { watcher?.close(); listeners.clear(); }
  };
}

export type Admission = ReturnType<typeof createAdmission>;
