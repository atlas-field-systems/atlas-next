import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { chromium } from 'playwright';
import { startCore } from '../../core/server/index.ts';
import { setupAdmin } from '../../core/server/testing/harness.ts';

test('protected Core serves the map after login and revokes the session on sign-out', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'atlas-ui-login-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const cert = join(dataDir, 'cert.pem'), key = join(dataDir, 'key.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', '/CN=localhost', '-keyout', key, '-out', cert], { stdio: 'ignore' });
  const apiKey = randomUUID(), password = randomUUID();
  setupAdmin(dataDir, 'demo', password);
  const core = await startCore({ dataDir, apiKeys: [apiKey], host: '127.0.0.1', port: 0,
    interfaceDir: fileURLToPath(new URL('../dist/', import.meta.url)),
    tls: { key: await readFile(key), cert: await readFile(cert) } });
  t.after(async () => { const closed = once(core, 'close'); core.close(); core.closeAllConnections(); await closed; });
  const browser = await chromium.launch({ channel: process.env.ATLAS_BROWSER_CHANNEL ?? 'chrome', args: ['--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ ignoreHTTPSErrors: true });
    page.setDefaultTimeout(10000);
    const origin = 'https://127.0.0.1:' + core.address().port;
    await page.goto(origin + '/map');
    await page.getByRole('heading', { name: 'Sign in to Core' }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('next'), '/map');
    await page.getByLabel('API key').fill(apiKey);
    await page.getByLabel('Username').fill('demo');
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByRole('status').filter({ hasText: 'Core connected' }).waitFor();
    assert.equal(new URL(page.url()).pathname, '/map');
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
