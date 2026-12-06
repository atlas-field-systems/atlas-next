import { readSettings } from './settings.ts';
import { terminal } from './terminal.ts';
import { startIp } from './ip.ts';
import { isRecord } from '../shared/record.ts';
import { GatewayAssets } from './gateway-assets.ts';
import { startCoreLink } from './core-link.ts';

export async function runGateway(file: string, interactive: boolean) {
  const { host, port, secret, toleranceMs, coreUrl, apiKey } = readSettings(file);
  const assets = new GatewayAssets();
  let link: Awaited<ReturnType<typeof startCoreLink>> | undefined;
  let ipStatus = 'waiting for Core';
  const event = interactive ? terminal(file, () => ({
    gatewayId: link?.gatewayId, coreUrl, connected: link?.connected ?? false, ipStatus,
    assets: [...assets.entries()].map(([id, { description }]) => ({
      id, type: isRecord(description) ? description.type : 'unknown',
      contact: assets.inContact(id), tasks: link?.stateFor(id)?.tasks
    }))
  })) : () => {};
  const core = await startCoreLink({ coreUrl, apiKey, assets, path: file + '.state', retryRegistration: interactive,
    event, diagnostic: interactive ? event : undefined });
  link = core;
  startIp(host, port, secret, toleranceMs, core.registerAsset, (identity, inContact) => {
    assets.setContact(identity, inContact);
    event(identity + (inContact ? ' in contact' : ' out of contact'));
    return core.contact(identity, inContact);
  }, core.subscribe, core.sink, address => {
    ipStatus = 'listening on ' + address.address + ':' + address.port;
    if (interactive) event('IP ' + ipStatus);
    else console.log(JSON.stringify(address));
  });
}
