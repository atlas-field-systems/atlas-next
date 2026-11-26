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
  const log = createEventLog(run.eventLog, id => keys.active(id));
  const append = (event: object) => log.append(event);
  const contact = new GatewayContact(gatewayContactTimeout(config.dataDir, config.gatewayContactTimeoutMs), event => {
    try { append(event); }
    catch (error) {
      if (!('inContact' in event) || event.inContact !== false) throw error;
      run.diagnostic('Could not record gateway contact timeout: ' + String(error));
    }
  });
  const picture = new AssetPicture(contact);
  const tasks = new Tasks(append, picture);
  const authenticate = (header?: string) => keys.authenticate(header);
  const routes = [
    ...pluginRoutes(),
    ...registrationRoutes(picture, contact),
    ...pauseRoutes(picture),
    ...reportRoutes(picture),
    ...taskRoutes(tasks),
    ...objectRoutes(run.directory),
    ...geoFeatureRoutes(append),
    ...apiKeyRoutes(keys, accounts, id => log.disconnect(id)),
    ...accountRoutes(accounts)
  ];
  const server = createServer(config.tls, dispatch(routes, authenticate, append, key => contact.heard(key)));
  server.once('close', () => { accounts.close(); keys.close(); contact.close(); run.diagnostic('Core stopped'); });
  log.attach(server, header => {
    const key = authenticate(header);
    return key && fingerprint(key);
  }, header => { if (header) contact.heard(header.slice(7)); });
  server.listen(config.port, config.host);
  await once(server, 'listening');
  run.diagnostic('Core started');
  return Object.assign(server, { eventLog: run.eventLog });
}
