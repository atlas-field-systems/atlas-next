import { pluginRoutes } from './plugins.ts';
import { createEventLog } from './live-events.ts';
import { createServer, type ServerOptions } from 'node:https';
import { once } from 'node:events';
import { join } from 'node:path';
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
  const log = createEventLog(join(config.dataDir, 'events.jsonl'));
  const append = (event: object) => log.append(event);
  const contact = new GatewayContact(config.gatewayContactTimeoutMs ?? 30_000, append);
  const picture = new AssetPicture(contact);
  const tasks = new Tasks(append, assetId => picture.get(assetId)?.reports.settings?.pause === true,
    assetId => picture.inContact(assetId) === false);
  const keys = new ApiKeys(config.dataDir, config.apiKeys);
  const authenticate = (header?: string) => keys.authenticate(header);
  const routes = [
    ...pluginRoutes(),
    ...registrationRoutes(picture, tasks),
    ...pauseRoutes(picture),
    ...reportRoutes(picture),
    ...taskRoutes(tasks),
    ...objectRoutes(config.dataDir),
    ...geoFeatureRoutes(append),
    ...apiKeyRoutes(keys, accounts, id => log.disconnect(id)),
    ...accountRoutes(accounts)
  ];
  const server = createServer(config.tls, dispatch(routes, authenticate, append, key => contact.heard(key)));
  server.once('close', () => { accounts.close(); keys.close(); contact.close(); });
  log.attach(server, header => {
    const key = authenticate(header);
    return key && fingerprint(key);
  });
  server.listen(config.port, config.host);
  await once(server, 'listening');
  return server;
}
