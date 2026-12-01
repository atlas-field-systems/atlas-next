import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { chromium, devices } from 'playwright';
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
    const page = await browser.newPage({ ...devices['Desktop Safari'], ignoreHTTPSErrors: true, viewport: { width: 640, height: 800 } });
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
    await page.getByRole('complementary', { name: 'Assets panel' }).waitFor();
    await page.getByRole('region', { name: 'Map', exact: true }).getByRole('button', { name: 'Zoom in' }).click();
    await page.setViewportSize({ width: 1280, height: 800 });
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

test('mobile browsers show the laptop notice without connecting to Core', async t => {
  const dataDir = await createTestDirectory('atlas-ui-mobile-');
  const { url } = await startTestCore(t, dataDir, [], undefined, {
    interfaceDir: fileURLToPath(new URL('../dist/', import.meta.url))
  });
  const browser = await chromium.launch({ channel: process.env.ATLAS_BROWSER_CHANNEL ?? 'chrome' });
  try {
    const cases = [
      { name: 'phone using a mobile user agent', route: '/login', device: devices['iPhone 13'] },
      {
        name: 'tablet requesting the desktop site', route: '/map?symbols',
        device: { ...devices['iPad Mini'], userAgent: devices['Desktop Chrome'].userAgent }
      },
      {
        name: 'iPad with a trackpad requesting the desktop site', route: '/map',
        device: { ...devices['Desktop Safari'], viewport: devices['iPad Mini'].viewport },
        browserSignals: { maxTouchPoints: { value: 5 } }
      },
      {
        name: 'Android tablet with a mouse requesting the desktop site', route: '/map',
        device: {
          viewport: devices['iPad Mini'].viewport,
          userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36'
        },
        browserSignals: { maxTouchPoints: { value: 5 }, contacts: { value: {} } }
      }
    ];
    for (const { name, route, device, browserSignals } of cases) {
      await t.test(name, async () => {
        const page = await browser.newPage({ ...device, ignoreHTTPSErrors: true });
        try {
          if (browserSignals) {
            await page.addInitScript(signals => Object.defineProperties(navigator, signals), browserSignals);
          }
          const requests = [];
          page.on('request', request => {
            if (['fetch', 'xhr'].includes(request.resourceType())) requests.push(request.url());
          });
          page.on('websocket', socket => requests.push(socket.url()));
          await page.goto(url.origin + route);
          await page.getByRole('heading', { name: 'Open Atlas on a laptop' }).waitFor({ timeout: 5000 });
          assert.deepEqual(requests, []);
        } finally { await page.close(); }
      });
    }
  } finally { await browser.close(); }
});
