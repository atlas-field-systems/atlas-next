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

interface Config {
  dataDir: string;
  apiKeys: readonly string[];
  tls: Pick<ServerOptions, 'cert' | 'key'>;
  port: number;
  host: string;
}

export async function startCore(config: Config) {
  const picture = new AssetPicture();
  const accounts = new Accounts(config.dataDir);
  const log = createEventLog(join(config.dataDir, 'events.jsonl'));
  const append = (event: object) => log.append(event);
  const tasks = new Tasks(append, assetId => picture.get(assetId)?.reports.settings?.pause === true);
  const authenticate = (header?: string) => config.apiKeys.find(key =>
    key.length > 0 && header === 'Bearer ' + key);
  const routes = [
    ...pluginRoutes(),
    ...registrationRoutes(picture, tasks),
    ...pauseRoutes(picture),
    ...reportRoutes(picture),
    ...taskRoutes(tasks),
    ...objectRoutes(config.dataDir),
    ...geoFeatureRoutes(append),
    ...accountRoutes(accounts)
  ];
  const server = createServer(config.tls, dispatch(routes, authenticate, append));
  server.once('close', () => accounts.close());
  log.attach(server, header => Boolean(authenticate(header)));
  server.listen(config.port, config.host);
  await once(server, 'listening');
  return server;
}
