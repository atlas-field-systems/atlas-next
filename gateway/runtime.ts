import { readSettings } from './settings.ts';
import { terminal } from './terminal.ts';
import { startIp } from './ip.ts';
import { startCoreLink, type AssetView } from './core-link.ts';

export async function runGateway(file: string, interactive: boolean) {
  const { host, port, secret, toleranceMs, coreUrl, apiKey } = readSettings(file);
  let link: Awaited<ReturnType<typeof startCoreLink>> | undefined;
  let readAssets: () => AssetView[] = () => [];
  let ipStatus = 'waiting for Core';
  const event = interactive ? terminal(file, () => ({
    gatewayId: link?.gatewayId, coreUrl, connected: link?.connected ?? false, ipStatus,
    assets: readAssets()
  })) : () => {};
  const core = await startCoreLink({ coreUrl, apiKey, path: file + '.state', retryRegistration: interactive,
    event, diagnostic: interactive ? event : undefined,
    // Saved Assets are visible while the gateway is still waiting for Core.
    onAssets: read => { readAssets = read; } });
  link = core;
  startIp(host, port, secret, toleranceMs, core.registerAsset, (identity, inContact) => {
    const reported = core.contact(identity, inContact);
    event(identity + (inContact ? ' in contact' : ' out of contact'));
    return reported;
  }, core.subscribe, core.sink, address => {
    ipStatus = 'listening on ' + address.address + ':' + address.port;
    if (interactive) event('IP ' + ipStatus);
    else console.log(JSON.stringify(address));
  });
}
