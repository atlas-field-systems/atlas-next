import type { IncomingHttpHeaders } from 'node:http';
import type { Accounts } from '../admin/accounts.ts';
import { apiKeyRoutes, fingerprint, type ApiKeys } from '../admin/api-keys.ts';
import type { GatewayContact, GatewayId } from '../assets/contact.ts';
import { createEventTickets } from '../events/event-tickets.ts';
import { versionMismatch } from './version.ts';

interface Rejection {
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

interface StreamRequest {
  ticket: string | null;
  // Preserve upgrade rejection order and validate the stream before recording contact.
  checkPath: () => Rejection | undefined;
  checkStream: () => Rejection | undefined;
}

export interface AdmittedCaller {
  apiKeyId: string;
  gatewayId: GatewayId | undefined;
  recheck: () => boolean | undefined;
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

  function admit(headers: IncomingHttpHeaders, stream?: StreamRequest): AdmissionResult {
    try {
      const token = stream?.ticket ?? null;
      const ticket = token === null ? undefined : tickets.consume(token);
      if (token !== null && (!ticket || !keyActive(ticket.apiKeyId))) return rejected(invalidKey);
      const apiKeyId = ticket?.apiKeyId ?? check('read API keys', () => open ? openKeyId : keys.authenticate(headers.authorization));
      if (!apiKeyId) return rejected(invalidKey);
      const mismatch = versionMismatch('Program', headers['atlas-protocol-version'] ?? ticket?.version);
      if (mismatch) return rejected({ status: 409, body: mismatch });
      const invalidPath = stream?.checkPath();
      if (invalidPath) return rejected(invalidPath);
      const header = headers['atlas-gateway-id'];
      const gatewayId = check('read gateway records', () => contact.identify(header));
      if (header !== undefined && !gatewayId) return rejected({ status: 404, body: { error: 'Unknown gateway' } });
      const invalidStream = stream?.checkStream();
      if (invalidStream) return rejected(invalidStream);
      const recordContact = () => {
        if (gatewayId) check('record gateway contact', () => contact.heard(gatewayId));
      };
      recordContact();
      return { kind: 'admitted', caller: {
        apiKeyId, gatewayId, recordContact,
        recheck() {
          try {
            return keyActive(apiKeyId) && (!ticket || ticket.sessionActive());
          } catch (error) {
            if (!(error instanceof AdmissionError)) throw error;
            return undefined;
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
