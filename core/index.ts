import { pluginRoutes } from './plugins.ts';
import { createEventLog } from './live-events.ts';
import { createServer, type ServerOptions } from 'node:https';
import { once } from 'node:events';
import { createRun } from './run.ts';
import { gatewayContactTimeout } from './settings.ts';
import { dispatch } from './routing.ts';
import { registrationRoutes } from './registration.ts';
import { objectRoutes } from './objects.ts';
import { geoFeatureRoutes } from './geo-features.ts';

import { AssetPicture, reportRoutes } from './reports.ts';
import { pauseRoutes } from './pause.ts';
import { Tasks, taskRoutes } from './tasks.ts';
import { Accounts, accountRoutes } from './accounts.ts';

import { GatewayContact } from './contact.ts';
import { ApiKeys, apiKeyRoutes, fingerprint } from './api-keys.ts';

interface Config {
  gatewayContactTimeoutMs?: number;
  dataDir: string;
  apiKeys: readonly string[];
  tls: Pick<ServerOptions, 'cert' | 'key'>;
  port: number;
  host: string;
}

export async function startCore(config: Config) {
  const accounts = new Accounts(config.dataDir);
  const run = createRun(config.dataDir);
  const keys = new ApiKeys(config.dataDir, config.apiKeys);
  const active = (id: string) => {
    try { return keys.active(id); } catch { return undefined; }
  };
  const log = createEventLog(run.eventLog, active, () => {
    process.exitCode = 1;
    server.close();
    server.closeAllConnections();
    run.diagnostic('Stopping Core after event log rollback failed');
  });
  const append = (...events: object[]) => log.append(...events);
  const timeoutMs = gatewayContactTimeout(config.dataDir, config.gatewayContactTimeoutMs);
  const contact = new GatewayContact(timeoutMs, append,
    error => run.diagnostic('Could not record gateway contact timeout: ' + String(error)));
  const picture = new AssetPicture(contact);
  const tasks = new Tasks(append, picture);
  const authenticate = (header?: string) => keys.authenticate(header);
  const objects = objectRoutes(run.directory);
  const routes = [
    ...pluginRoutes(),
    ...registrationRoutes(picture, contact),
    ...pauseRoutes(picture),
    ...reportRoutes(picture),
    ...taskRoutes(tasks),
    ...objects.routes,
    ...geoFeatureRoutes(append),
    ...apiKeyRoutes(keys, accounts, id => { log.disconnect(id); objects.disconnect(id); }),
    ...accountRoutes(accounts)
  ];
  const server = createServer(config.tls, dispatch(routes, authenticate, append, key => contact.heard(key), run.diagnostic));
  const watcher = keys.watch(() => { log.recheck(); objects.recheck(active); });
  server.once('close', () => {
    watcher?.close();
    accounts.close();
    keys.close();
    contact.close();
    log.close();
    run.diagnostic('Core stopped');
  });
  log.attach(server, timeoutMs, header => {
    const key = authenticate(header);
    return key && fingerprint(key);
  }, header => { if (header) contact.heard(header.slice(7)); }, () => objects.recheck(active));
  try {
    server.listen(config.port, config.host);
    await once(server, 'listening');
  } catch (error) {
    server.close();
    throw error;
  }
  run.diagnostic('Core started');
  return Object.assign(server, { eventLog: run.eventLog });
}
