import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { createTestDirectory, startTestCore } from '../../core/server/testing/harness.ts';

function colors(data, info, { x, y, width, height }) {
  let amber = 0, green = 0, blue = 0, solidBlue = 0;
  for (let row = Math.round(y); row < Math.round(y + height); row++) {
    for (let col = Math.round(x); col < Math.round(x + width); col++) {
      const i = (row * info.width + col) * info.channels;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      if (r > g + 28 && g > b + 45 && r > 150) amber++;
      if (g > r + 18 && g > b + 32 && g > 100) green++;
      if (b > g + 6 && g > r + 30) blue++;
      if (b - r > 105 && g > r + 65) solidBlue++;
    }
  }
  return { amber, green, blue, solidBlue };
}

async function readFrame(png, regions) {
  const { data, info } = await sharp(Buffer.from(png, 'base64')).raw().toBuffer({ resolveWithObject: true });
  const panel = colors(data, info, regions.panel);
  const symbol = colors(data, info, regions.symbol);
  return {
    panel: panel.amber > 35 ? 'out' : panel.green > 35 ? 'in' : 'absent',
    symbol: symbol.blue < 20 ? 'absent' : symbol.amber >= 3 ? 'out' : 'in',
    dimmed: symbol.solidBlue < 20
  };
}

test('a sensor stays visible and its contact warning agrees with the panel in each captured frame', async t => {
  const dir = await createTestDirectory('atlas-contact-warning-');
  await writeFile(join(dir, 'settings.json'), JSON.stringify({ open: true }));
  const core = await startTestCore(t, dir, [], 600000, {
    interfaceDir: fileURLToPath(new URL('../dist', import.meta.url))
  });
  const gateway = await core.registerGateway();
  const { body: { assetId } } = await gateway.register({
    description: { type: 'sensor', commands: [], reports: ['position', 'battery'], settings: [] },
    availableCommands: []
  });
  async function report(kind, payload) {
    assert.equal((await gateway.send('/assets/' + assetId + '/reports/' + kind, payload)).status, 201);
  }
  await report('contact', { inContact: true });
  await report('position', { latitude: 42, longitude: -73, altitude: 9, heading: 0 });
  await report('battery', { percent: 74 });

  const browser = await chromium.launch({
    channel: process.env.ATLAS_BROWSER_CHANNEL ?? 'chrome', args: ['--enable-unsafe-swiftshader']
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, ignoreHTTPSErrors: true });
  await page.goto(new URL('/map', core.url).href);
  await page.getByRole('button', { name: 'Inspect Sensor ' + assetId }).click();
  await page.getByText('74%', { exact: true }).waitFor();
  const panel = await page.locator('.asset-details .contact-ok').boundingBox();
  const map = await page.locator('.atlas-map canvas').boundingBox();
  // The map centers its single positioned sensor. Exclude the label beneath it.
  const regions = { panel, symbol: { x: map.x + map.width / 2 - 22, y: map.y + map.height / 2 - 24, width: 47, height: 45 } };
  const tooltipImage = page.getByRole('tooltip').locator('img');
  let healthyIcon;
  const client = await page.context().newCDPSession(page);
  const frames = [];
  let step = 0;
  let decoding = Promise.resolve();
  client.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    void client.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    const receivedAtStep = step;
    decoding = decoding.then(async () => {
      frames.push({ step: receivedAtStep, ms: metadata.timestamp * 1000, ...await readFrame(data, regions) });
    });
  });
  await client.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
  try {
    for (step = 0; step <= 12; step++) {
      const expected = step % 2 ? 'out' : 'in';
      if (step) await report('contact', { inContact: expected === 'in' });
      const deadline = Date.now() + 15000;
      while (!frames.some(frame => frame.step === step && frame.panel === expected && frame.symbol === expected)) {
        await decoding;
        assert.ok(Date.now() < deadline, 'No settled ' + expected + ' frame at step ' + step + ': ' + JSON.stringify(frames.at(-1)));
        await wait(20);
      }
      if (step === 0) {
        await page.mouse.move(map.x + map.width / 2, map.y + map.height / 2);
        await tooltipImage.waitFor();
        healthyIcon = await tooltipImage.getAttribute('src');
        assert.ok(healthyIcon);
      } else {
        await page.waitForFunction(({ healthyIcon, inContact }) => {
          const src = document.querySelector('[role="tooltip"] img')?.getAttribute('src');
          return Boolean(src) && (src === healthyIcon) === inContact;
        }, { healthyIcon, inContact: expected === 'in' }, { timeout: 5000 });
      }
      await wait(160);
    }
  } finally {
    await client.send('Page.stopScreencast');
    await decoding;
    const artifacts = process.env.ATLAS_TEST_ARTIFACT_DIR ?? await mkdtemp(join(tmpdir(), 'atlas-contact-frames-'));
    await mkdir(artifacts, { recursive: true });
    const artifact = join(artifacts, 'contact-warning-frames.json');
    await writeFile(artifact, JSON.stringify(frames, null, 2));
    t.diagnostic('Captured frames: ' + artifact);
  }
  assert.deepEqual(frames.filter(frame => frame.step > 0 && (frame.panel === 'absent' || frame.panel !== frame.symbol || frame.dimmed !== (frame.panel === 'out'))), []);
});
