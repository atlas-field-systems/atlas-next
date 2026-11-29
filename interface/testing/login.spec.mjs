import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { chromium } from 'playwright';
import { setInitialMapPreferences } from './map-preferences.mjs';
import { createTestDirectory, setupAdmin, startTestCore } from '../../core/server/testing/harness.ts';

test('protected Core serves the map after login and revokes the session on sign-out', async t => {
  const dataDir = await createTestDirectory('atlas-ui-login-');
  const password = randomUUID();
  setupAdmin(dataDir, 'demo', password);
  const { apiKey, url } = await startTestCore(t, dataDir, [], undefined, {
    interfaceDir: fileURLToPath(new URL('../dist/', import.meta.url))
  });
  const browser = await chromium.launch({ channel: process.env.ATLAS_BROWSER_CHANNEL ?? 'chrome', args: ['--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ ignoreHTTPSErrors: true });
    page.setDefaultTimeout(10000);
    const origin = url.origin;
    await setInitialMapPreferences(page);
    await page.goto(origin + '/map');
    await page.getByRole('heading', { name: 'Sign in to Core' }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('next'), '/map');
    await page.getByLabel('API key').fill(apiKey);
    await page.getByLabel('Username').fill('demo');
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByRole('status').filter({ hasText: 'Core connected' }).waitFor();
    assert.equal(new URL(page.url()).pathname, '/map');
    await page.goto(origin + '/map?symbols');
    await page.getByRole('status').filter({ hasText: 'Core connected' }).waitFor();
    assert.equal(await page.getByRole('link', { name: 'Symbol preview' }).count(), 0);
    await page.reload();
    await page.getByRole('button', { name: 'Settings' }).click();
    const logout = page.waitForResponse(r => r.url() === origin + '/logout');
    await page.getByRole('button', { name: 'Sign out' }).click();
    assert.equal((await logout).status(), 200);
    await page.getByRole('heading', { name: 'Sign in to Core' }).waitFor();
    await page.goto(origin + '/map');
    await page.getByRole('heading', { name: 'Sign in to Core' }).waitFor();
    assert.equal(new URL(page.url()).pathname, '/login');
  } finally { await browser.close(); }
});
