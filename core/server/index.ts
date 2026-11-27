import { pluginRoutes } from './plugins/plugins.ts';
import { createEventTickets } from './events/event-tickets.ts';
import { createEventLog } from './events/live-events.ts';
import { createServer, type ServerOptions } from 'node:https';
import { once } from 'node:events';
import { createRun } from './events/run.ts';
import { coreSettings } from './assets/settings.ts';
import { dispatch, readRoutes, type Route } from './http/routing.ts';
import { registrationRoutes } from './assets/registration.ts';
import { objectRoutes } from './http/objects.ts';
import { geoFeatureRoutes } from './map/geo-features.ts';

import { AssetPicture, reportRoutes } from './assets/reports.ts';
import { pauseRoutes } from './assets/pause.ts';
import { Tasks, taskRoutes } from './tasks/tasks.ts';
import { Accounts, accountRoutes } from './admin/accounts.ts';

import { GatewayContact } from './assets/contact.ts';
import { ApiKeys, apiKeyRoutes, fingerprint } from './admin/api-keys.ts';

interface Config {
  gatewayContactTimeoutMs?: number;
  dataDir: string;
  apiKeys: readonly string[];
  tls: Pick<ServerOptions, 'cert' | 'key'>;
  port: number;
  host: string;
}

export async function startCore(config: Config) {
  const { open, timeoutMs } = coreSettings(config.dataDir, config.gatewayContactTimeoutMs);
  const accounts = new Accounts(config.dataDir, open);
  const run = createRun(config.dataDir);
  const keys = new ApiKeys(config.dataDir, config.apiKeys);
  const active = (id: string) => {
    try { return open || keys.active(id); } catch { return undefined; }
  };
  const tickets = createEventTickets(session => accounts.sessionActive(session));
  const log = createEventLog(run.eventLog, active, () => {
    process.exitCode = 1;
    server.close();
    server.closeAllConnections();
    run.diagnostic('Stopping Core after event log rollback failed');
  });
  const append = (...events: object[]) => log.append(...events);
  const contact = new GatewayContact(timeoutMs, append,
    error => run.diagnostic('Could not record gateway contact timeout: ' + String(error)));
  const picture = new AssetPicture(contact);
  const tasks = new Tasks(append, picture, log.stateChanged);
  const authenticate = (header?: string) => open ? 'open-run' : keys.authenticate(header);
  const objects = objectRoutes(run.directory);
  const features = geoFeatureRoutes(append);
  const routes: Route[] = [
    { method: 'GET', path: /^\/picture$/, handle: ({ reply }) => reply(200, {
      gateways: contact.snapshot(),
      assets: picture.assetViews(),
      tasks: tasks.list(),
      taskQueues: tasks.listQueues(),
      observations: Array.from(picture.observations.values()),
      geoFeatures: Array.from(features.geoFeatures.values()),
      objects: Array.from(objects.objects.values())
    }) },
    ...readRoutes('/assets', () => picture.assetIds(), id => picture.assetView(id)),
    ...readRoutes('/gateways', () => contact.ids(), id => contact.get(id)),
    ...readRoutes('/observations', () => picture.observations.keys(), id => picture.observations.get(id)),
    ...readRoutes('/geo-features', () => features.geoFeatures.keys(), id => features.geoFeatures.get(id)),
    ...readRoutes('/objects', () => objects.objects.keys(), id => objects.objects.get(id)),
    ...readRoutes('/task-queues', () => picture.assetIds(), id => tasks.getQueue(id)),
    ...readRoutes('/tasks', () => tasks.ids(), id => tasks.get(id)),
    tickets.route,
    ...pluginRoutes(),
    ...registrationRoutes(picture, contact),
    ...pauseRoutes(picture, log.stateChanged),
    ...reportRoutes(picture),
    ...taskRoutes(tasks),
    ...objects.routes,
    ...features.routes,
    ...apiKeyRoutes(keys, accounts, id => { log.disconnect(id); objects.disconnect(id); }),
    ...accountRoutes(accounts)
  ];
  const server = createServer(config.tls, dispatch(routes, authenticate, append, contact, run.diagnostic));
  const watcher = keys.watch(() => { log.recheck(); objects.recheck(active); });
  server.once('close', () => {
    watcher?.close();
    accounts.close();
    keys.close();
    contact.close();
    log.close();
    run.diagnostic('Core stopped');
  });
  log.attach(server, timeoutMs, tickets.consume, header => {
    const key = authenticate(header);
    return key && fingerprint(key);
  }, contact, () => objects.recheck(active), (assetId, gatewayId) =>
    picture.gatewayFor(assetId) === gatewayId ? tasks.fullState(assetId) : undefined);
  try {
    if (open) {
      append({ type: 'openRun' });
      const warning = 'OPEN run: authentication is disabled. Every caller has Admin access.';
      console.warn(warning);
      run.diagnostic(warning);
    }
    server.listen(config.port, config.host);
    await once(server, 'listening');
  } catch (error) {
    server.close();
    throw error;
  }
  run.diagnostic('Core started');
  return Object.assign(server, { eventLog: run.eventLog });
}
