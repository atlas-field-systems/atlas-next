import type { IssueId } from '../ids.ts';
import type { Route } from '../http/routing.ts';
import type { Observations } from '../observations/observations.ts';
import { isObservation, validationErrors } from '@atlas/protocol';

export function pluginRoutes(observations: Observations, issueId: IssueId) {
  const plugins = new Set<string>();
  function identify(header: string | string[] | undefined) {
    if (typeof header === 'string' && plugins.has(header)) return header;
  }
  const routes: Route[] = [{
    method: 'POST', path: /^\/plugins\/registrations$/,
    handle({ req, append, reply, withJson }) {
      const header = req.headers['atlas-plugin-id'];
      const knownId = identify(header);
      if (header !== undefined && !knownId) return reply(404, { error: 'Unknown Plugin' });
      return withJson(body => {
        if (!body || typeof body !== 'object' || !('actions' in body) ||
            !Array.isArray(body.actions) || !body.actions.every(action => typeof action === 'string' && action.trim())) {
          return reply(400, { error: 'Expected an array of action names' });
        }
        const pluginId = knownId ?? issueId('P');
        append({ type: 'pluginRegistration', pluginId, actions: body.actions });
        plugins.add(pluginId);
        reply(201, { pluginId });
      });
    }
  }, {
    method: 'POST', path: /^\/plugins\/observations$/,
    handle({ req, reply, requireKey, withJson }) {
      const header = req.headers['atlas-plugin-id'];
      if (header === undefined) return reply(403, { error: 'Atlas-Plugin-Id required' });
      const pluginId = identify(header);
      if (!pluginId) return reply(404, { error: 'Unknown Plugin' });
      return withJson(async payload => {
        if (!isObservation(payload)) return reply(400, { reasons: validationErrors(isObservation) });
        const result = await observations.record({ pluginId }, payload, requireKey);
        reply(result.status, result.body);
      });
    }
  }];
  return { routes, identify };
}
