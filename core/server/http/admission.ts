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

interface AuthenticatedCaller {
  apiKeyId: string;
  recheck: () => AdmissionStatus;
  requireKey: () => void;
}

export interface AdmittedCaller extends AuthenticatedCaller {
  gatewayId: GatewayId | undefined;
  // Each door records contact once its own checks pass. Throws AdmissionError on a store fault.
  recordContact: () => void;
}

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

  function check<T>(operation: string, read: () => T): T {
    try { return read(); }
    catch (error) {
      diagnostic('Admission could not ' + operation + ': ' + String(error));
      throw new AdmissionError(unavailable);
    }
  }

  function authenticate(headers: IncomingHttpHeaders, token: string | null = null): AuthenticatedCaller {
    const ticket = token === null ? undefined : tickets.consume(token);
    if (token !== null && (!ticket || !keyActive(ticket.apiKeyId))) throw new AdmissionError(invalidKey);
    const apiKeyId = ticket?.apiKeyId ?? check('read API keys', () => open ? openKeyId : keys.authenticate(headers.authorization));
    if (!apiKeyId) throw new AdmissionError(invalidKey);
    const mismatch = versionMismatch('Program', headers['atlas-protocol-version'] ?? ticket?.version);
    if (mismatch) throw new AdmissionError({ status: 409, body: mismatch });
    return {
      apiKeyId,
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
    };
  }

  function admit(headers: IncomingHttpHeaders, authenticated: AuthenticatedCaller): AdmittedCaller {
    const header = headers['atlas-gateway-id'];
    const gatewayId = check('read gateway records', () => contact.identify(header));
    if (header !== undefined && !gatewayId) throw new AdmissionError({ status: 404, body: { error: 'Unknown gateway' } });
    return { ...authenticated, gatewayId, recordContact() {
      if (gatewayId) check('record gateway contact', () => contact.heard(gatewayId));
    } };
  }

  return {
    authenticate,
    admit,
    routes: [tickets.route, ...apiKeyRoutes(keys, accounts, apiKeyId => notify({ kind: 'revoked', apiKeyId }))],
    heartbeat: () => notify({ kind: 'heartbeat' }),
    onRecheck(listener: (reason: Recheck) => void) { listeners.add(listener); },
    start() { watcher ??= keys.watch(() => notify({ kind: 'keysChanged' })); },
    close() { watcher?.close(); listeners.clear(); }
  };
}

export type Admission = ReturnType<typeof createAdmission>;
