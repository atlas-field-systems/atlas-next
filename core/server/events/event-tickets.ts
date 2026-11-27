import { randomUUID } from 'node:crypto';
import { protocolVersion } from '@atlas/protocol';
import { fingerprint } from '../admin/api-keys.ts';
import type { Route } from '../http/routing.ts';

const ticketLifetimeMs = 30_000;

interface Ticket {
  apiKeyId: string;
  session: string;
  version: string;
  expires: number;
}

export function createEventTickets(sessionActive: (session: string) => boolean) {
  const pending = new Map<string, Ticket>();
  const route: Route = {
    method: 'POST', path: /^\/events\/tickets$/,
    handle({ req, res, reply, apiKey }) {
      const session = req.headers['x-atlas-session'] ?? '';
      if (typeof session !== 'string' || !sessionActive(session)) return reply(401, {});
      const token = randomUUID();
      pending.set(token, { apiKeyId: fingerprint(apiKey), session, version: protocolVersion, expires: Date.now() + ticketLifetimeMs });
      setTimeout(() => pending.delete(token), ticketLifetimeMs).unref();
      res.setHeader('cache-control', 'no-store');
      reply(201, { ticket: token });
    }
  };
  function consume(token: string) {
    const ticket = pending.get(token);
    pending.delete(token);
    if (!ticket || Date.now() >= ticket.expires || !sessionActive(ticket.session)) return;
    return { apiKeyId: ticket.apiKeyId, version: ticket.version, sessionActive: () => sessionActive(ticket.session) };
  }
  return { route, consume };
}
