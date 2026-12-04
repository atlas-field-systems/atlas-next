import { pictureReader } from './events/picture.ts';
import { pluginRoutes } from './plugins/plugins.ts';
import { createEventTickets } from './events/event-tickets.ts';
import { createEventLog } from './events/live-events.ts';
import { createServer, type ServerOptions } from 'node:https';
import { once } from 'node:events';
import { createRun } from './events/run.ts';
import { coreSettings } from './assets/settings.ts';
import { dispatch, readRoutes, type Route } from './http/routing.ts';
import { objectRoutes } from './http/objects.ts';
import { geoFeatureRoutes } from './map/geo-features.ts';
import { mapData, type MapDataSources } from './map/map-data.ts';
import { Observations } from './observations/observations.ts';

import { Assets } from './assets/assets.ts';
import { Tasks } from './tasks/tasks.ts';
import { Accounts, accountRoutes } from './admin/accounts.ts';

import { GatewayContact } from './assets/contact.ts';
import { ApiKeys, apiKeyRoutes, fingerprint } from './admin/api-keys.ts';
import { staticInterface, trustedCors } from './http/interface.ts';
import { openIdCounters } from './ids.ts';

interface Config {
  gatewayContactTimeoutMs?: number;
  dataDir: string;
  apiKeys: readonly string[];
  tls: Pick<ServerOptions, 'cert' | 'key'>;
  port: number;
  host: string;
  interfaceDir?: string;
  interfaceOrigin?: string;
  mapDataSources?: MapDataSources;
}

export async function startCore(config: Config) {
  const { open, timeoutMs, mapCacheBytes, idCounterFloors } = coreSettings(config.dataDir, config.gatewayContactTimeoutMs);
  const ids = openIdCounters(config.dataDir, idCounterFloors);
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
  const maps = mapData(config.dataDir, config.mapDataSources, run.diagnostic, mapCacheBytes, session => accounts.adminStatus(session));
  const observations = new Observations(append, maps.lookupHeights);
  const assets = new Assets(contact, observations, append, ids.issue);
  const tasks = new Tasks(append, assets, ids.issue);
  const authenticate = (header?: string) => open ? 'open-run' : keys.authenticate(header);
  const plugins = pluginRoutes(observations, ids.issue);
  const objects = objectRoutes(run.directory, plugins.identify, ids.issue);
  const features = geoFeatureRoutes(append);
  const readPicture = pictureReader(contact, assets, tasks, observations, features, objects);
  const routes: Route[] = [
    { method: 'GET', path: /^\/picture$/, handle: ({ reply }) => reply(200, readPicture()) },
    observations.historyRoute,
    ...readRoutes('/observations', () => observations.records.keys(), id => observations.records.get(id)),
    ...readRoutes('/geo-features', () => features.geoFeatures.keys(), id => features.geoFeatures.get(id)),
    ...readRoutes('/objects', () => objects.objects.keys(), id => objects.objects.get(id)),
    tickets.route,
    ...plugins.routes,
    ...contact.routes,
    ...assets.routes,
    ...tasks.routes,
    ...objects.routes,
    ...features.routes,
    ...maps.routes,
    ...apiKeyRoutes(keys, accounts, id => { log.disconnect(id); objects.disconnect(id); }),
    ...accountRoutes(accounts)
  ];
  const api = dispatch(routes, authenticate, append, contact, run.diagnostic);
  const hosted = config.interfaceDir ? staticInterface(config.interfaceDir, api) : api;
  const request = config.interfaceOrigin ? trustedCors(config.interfaceOrigin, hosted) : hosted;
  const server = createServer(config.tls, request);
  const watcher = keys.watch(() => { log.recheck(); objects.recheck(active); });
  server.once('close', () => {
    watcher?.close();
    accounts.close();
    keys.close();
    ids.close();
    contact.close();
    maps.close();
    log.close();
    run.diagnostic('Core stopped');
  });
  log.attach(server, timeoutMs, tickets.consume, header => {
    const key = authenticate(header);
    return key && fingerprint(key);
  }, contact, () => objects.recheck(active), readPicture);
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
  maps.start();
  return Object.assign(server, { eventLog: run.eventLog });
}
