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
  await link.registerAsset('sensor-1', { description, availableCommands: [] }, protocolVersion, signal);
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

test('writes wait while Core rechecks a still-valid gateway ID', { timeout: 10000 }, async t => {
  const core = await startTestCore(t);
  const other = await startTestCore(t);
  const authorities = getCACertificates();
  setDefaultCACertificates([...authorities, core.cert.toString(), other.cert.toString()]);
  t.after(() => setDefaultCACertificates(authorities));
  const assets = new GatewayAssets();
  const link = await startCoreLink({
    coreUrl: core.url.href, apiKey: core.apiKey, assets, path: join(core.dataDir, 'gateway.state'), retryRegistration: false, event() {}
  });
  t.after(() => link.close());
  await link.registerAsset('sensor', {
    description: { type: 'sensor', commands: [], reports: ['battery'], settings: [] }, availableCommands: []
  },
    protocolVersion, AbortSignal.timeout(5000));
  const originalId = link.gatewayId;
  const asset = assets.get('sensor');
  assert.ok(asset);
  const probing = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const fetch = globalThis.fetch;
  let redirected = false;
  t.mock.method(globalThis, 'fetch', async (input: URL, options: RequestInit) => {
    if (input.pathname === '/gateways/registrations') {
      probing.resolve();
      await release.promise;
    }
    const body: unknown = typeof options.body === 'string' ? JSON.parse(options.body) : undefined;
    if (!redirected && body && typeof body === 'object' && 'percent' in body && body.percent === 10) {
      redirected = true;
      return fetch(new URL(input.pathname, other.url), options);
    }
    return fetch(input, options);
  });
  const sink = link.sink('sensor');
  const send = (percent: number) => sink.report('report', { kind: 'battery', payload: { percent } });
  const first = send(10);
  await probing.promise;
  const queued = send(20);
  release.resolve();
  assert.deepEqual(await Promise.all([first, queued]), [[], []]);
  assert.equal(link.gatewayId, originalId);
  const result = await core.commandInterface.send('/assets/' + asset.assetId);
  assert.partialDeepStrictEqual(result.body, { reports: { battery: { percent: 20 } } });
});
