import assert from 'node:assert/strict';
import test from 'node:test';
import { getCACertificates, setDefaultCACertificates } from 'node:tls';
import { join } from 'node:path';
import { startTestCore } from '../core/server/testing/harness.ts';
import { GatewayAssets } from './gateway-assets.ts';
import { startCoreLink } from './core-link.ts';
import { protocolVersion } from '@atlas/protocol';

test('Core link delivers requested settings without a Fieldlink', { timeout: 10000 }, async t => {
  const core = await startTestCore(t);
  const authorities = getCACertificates();
  setDefaultCACertificates([...authorities, core.cert.toString()]);
  t.after(() => setDefaultCACertificates(authorities));
  const assets = new GatewayAssets();
  const link = await startCoreLink({
    coreUrl: core.url.href, apiKey: core.apiKey, assets, path: join(core.dataDir, 'gateway.state'), retryRegistration: false, event() {}
  });
  t.after(() => link.close());
  const signal = AbortSignal.timeout(5000);
  const description = { type: 'sensor', commands: [], reports: ['setting'], settings: ['pause'] };
  await link.registerAsset('sensor-1', description, protocolVersion, signal);
  const asset = assets.get('sensor-1');
  assert.ok(asset);
  const updated = Promise.withResolvers<unknown[]>();
  link.subscribe('sensor-1', state => {
    if (state.settings.length) updated.resolve(state.settings);
  }, signal);
  const setting = { name: 'pause', value: true };
  assert.equal((await core.commandInterface.send('/assets/' + asset.assetId + '/settings', setting)).status, 202);
  assert.deepEqual(await updated.promise, [setting]);
});
