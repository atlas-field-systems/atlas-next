import { randomUUID } from 'node:crypto';
import { validate } from '@atlas/protocol';
import type { Route } from '../http/routing.ts';

export function pluginRoutes(): Route[] {
  const plugins = new Map<string, string>();
  return [{
    method: 'POST', path: /^\/plugins\/registrations$/,
    handle({ apiKey, append, reply, withJson }) {
      return withJson(body => {
        if (!body || typeof body !== 'object' || !('actions' in body) ||
            !Array.isArray(body.actions) || !body.actions.every(action => typeof action === 'string' && action.trim())) {
          return reply(400, { error: 'Expected an array of action names' });
        }
        const pluginId = plugins.get(apiKey) ?? randomUUID();
        append({ type: 'pluginRegistration', pluginId, actions: body.actions });
        plugins.set(apiKey, pluginId);
        reply(201, { pluginId });
      });
    }
  }, {
    method: 'POST', path: /^\/plugins\/observations$/,
    handle({ apiKey, append, reply, withJson }) {
      const pluginId = plugins.get(apiKey);
      if (!pluginId) return reply(403, { error: 'Plugin registration required' });
      return withJson(payload => {
        const reasons = validate('observation', payload);
        if (reasons.length) return reply(400, { reasons });
        append({ type: 'report', kind: 'observation', pluginId, payload });
        reply(201, {});
      });
    }
  }];
}
