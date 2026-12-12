import { pictureReader } from './events/picture.ts';
import { pluginRoutes } from './plugins/plugins.ts';
import { attachLiveEvents } from './events/live-events.ts';
import { createEventLogStore } from './events/event-log-store.ts';
import { createAdmission } from './http/admission.ts';
import { createGatewayWrites } from './http/gateway-writes.ts';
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
import { ApiKeys } from './admin/api-keys.ts';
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
  openEventLog?: Parameters<typeof createEventLogStore>[0]['openFile'];
}

export async function startCore(config: Config) {
  const { open, timeoutMs, mapCacheBytes, idCounterFloors } = coreSettings(config.dataDir, config.gatewayContactTimeoutMs);
  const ids = openIdCounters(config.dataDir, idCounterFloors);
  const accounts = new Accounts(config.dataDir, open);
  const run = createRun(config.dataDir);
  const keys = new ApiKeys(config.dataDir, config.apiKeys);
  const log = createEventLogStore({
    path: run.eventLog,
    openFile: config.openEventLog,
    onSubscriberError: error => run.diagnostic('Event log subscriber failed: ' + String(error)),
    stop() {
      process.exitCode = 1;
      server.close();
      server.closeAllConnections();
      run.diagnostic('Stopping Core after event log rollback failed');
    }
  });
  const { append } = log;
  const contact = new GatewayContact(timeoutMs, append,
    error => run.diagnostic('Could not record gateway contact timeout: ' + String(error)));
  const admission = createAdmission({ keys, accounts, contact, open, diagnostic: run.diagnostic });
  const maps = mapData(config.dataDir, config.mapDataSources, run.diagnostic, mapCacheBytes, session => accounts.adminStatus(session));
  const observations = new Observations(append, maps.lookupHeights);
  const assets = new Assets(contact, observations, append, ids.issue);
  const tasks = new Tasks(append, assets, ids.issue);
  const plugins = pluginRoutes(observations, ids.issue);
  const objects = objectRoutes(run.directory, plugins.identify, ids.issue, admission);
  const features = geoFeatureRoutes(append);
  const picture = pictureReader(contact, assets, tasks, observations, features, objects);
  const routes: Route[] = [
    { method: 'GET', path: /^\/picture$/, handle: ({ reply }) => reply(200, picture.snapshot()) },
    observations.historyRoute,
    ...readRoutes('/observations', () => observations.records.keys(), id => observations.records.get(id)),
    ...readRoutes('/geo-features', () => features.geoFeatures.keys(), id => features.geoFeatures.get(id)),
    ...readRoutes('/objects', () => objects.objects.keys(), id => objects.objects.get(id)),
    ...admission.routes,
    ...plugins.routes,
    ...contact.routes,
    ...assets.routes,
    ...tasks.routes,
    ...objects.routes,
    ...features.routes,
    ...maps.routes,
    ...accountRoutes(accounts)
  ];
  const gatewayWrites = createGatewayWrites({ findAsset: id => assets.find(id), findTask: id => tasks.find(id) });
  const api = dispatch(routes, admission, gatewayWrites, append, run.diagnostic);
  const hosted = config.interfaceDir ? staticInterface(config.interfaceDir, api) : api;
  const request = config.interfaceOrigin ? trustedCors(config.interfaceOrigin, hosted) : hosted;
  const server = createServer(config.tls, request);
  server.once('close', () => {
    admission.close();
    accounts.close();
    keys.close();
    ids.close();
    contact.close();
    maps.close();
    log.close();
    run.diagnostic('Core stopped');
  });
  attachLiveEvents({ server, timeoutMs, admission, picture, log, diagnostic: run.diagnostic });
  try {
    if (open) {
      append({ type: 'openRun' });
      const warning = 'OPEN run: authentication is disabled. Every caller has Admin access.';
      console.warn(warning);
      run.diagnostic(warning);
    }
    server.listen(config.port, config.host);
    await once(server, 'listening');
    run.diagnostic('Core started');
    maps.start();
    admission.start();
  } catch (error) {
    server.close();
    throw error;
  }
  return Object.assign(server, { eventLog: run.eventLog });
}
