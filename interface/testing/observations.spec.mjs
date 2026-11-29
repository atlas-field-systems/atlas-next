import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage();
  await page.addInitScript(() => {
    localStorage.setItem('atlas.mapPreferences', JSON.stringify({ basemap: 'dark' }));
  });
  await page.goto(new URL('/map', process.env.ATLAS_INTERFACE_URL).href);
  await page.getByRole('button', { name: 'Observations', exact: true }).click();
  const reports = page.getByRole('list', { name: 'Observation feed' });
  const reading = reports.getByRole('button', { name: /^MeadowPoint|^Meadow Point/ });
  await reading.waitFor();
  const wind = reports.getByRole('button', { name: /Wind direction/ });
  await wind.waitFor();
  await page.evaluate(async () => {
    const resource = performance.getEntriesByType('resource').find(entry => new URL(entry.name).pathname.endsWith('/maplibre-gl.js'));
    const { Map } = await import(resource.name);
    const original = Map.prototype.getCanvas;
    Map.prototype.getCanvas = function () {
      window.atlasTestMap = this;
      Map.prototype.getCanvas = original;
      return original.call(this);
    };
    window.dispatchEvent(new Event('resize'));
  });
  const readGuides = () => page.evaluate(async () => {
    const { features } = await window.atlasTestMap.getSource('observations-areas').getData();
    return features.filter(feature => feature.properties.type === 'bearing-guide');
  });
  const waitForGuides = focused => page.waitForFunction(focused => {
    const map = window.atlasTestMap;
    return map?.getLayer('observations-areas-bearing') &&
      map.queryRenderedFeatures({ layers: ['observations-areas-bearing'] })
        .some(guide => guide.properties.focused === focused);
  }, focused);
  await waitForGuides(false);
  const initialGuides = await readGuides();
  assert.equal(initialGuides.length, 4);
  const reach = ({ geometry: { coordinates } }) =>
    Math.hypot(coordinates.at(-1)[0] - coordinates[0][0], coordinates.at(-1)[1] - coordinates[0][1]);
  assert.ok(initialGuides.every(guide => guide.geometry.type === 'LineString' && reach(guide) > 0));
  await wind.click();
  await waitForGuides(true);
  const followedGuides = await readGuides();
  const followed = followedGuides.find(guide => guide.properties.focused);
  const initial = initialGuides.find(guide => guide.geometry.coordinates[0].join() === followed?.geometry.coordinates[0].join());
  assert.ok(initial && followed && reach(followed) > reach(initial));
  await wind.click();
  await page.getByRole('heading', { name: 'Observations' }).hover();
  await reports.getByRole('button', { name: /Rain curtain/ }).waitFor();
  await reports.getByRole('button', { name: /Fog boundary/ }).waitFor();
  const waitForPoints = count => page.waitForFunction(count => {
    const map = window.atlasTestMap;
    return map?.getLayer('rl:icons') && new Set(map.queryRenderedFeatures({ layers: ['rl:icons'] })
      .filter(feature => /^rl:icon:observation-point(?:-focused)?$/.test(feature.properties._rl_icon))
      .map(feature => feature.id)).size === count;
  }, count);
  await waitForPoints(2);
  // Click a rendered observation mark with the feed closed.
  await page.getByRole('button', { name: 'Observations', exact: true }).click();
  const location = await page.waitForFunction(() => {
    const map = window.atlasTestMap;
    const canvas = map.getCanvas();
    if (canvas.clientWidth !== map.getContainer().clientWidth) return;
    const mark = map.queryRenderedFeatures({ layers: ['rl:icons'] })
      .find(feature => feature.properties._rl_label === 'Meadow');
    if (!mark) return;
    const point = map.project(mark.geometry.coordinates);
    if (!map.queryRenderedFeatures(point, { layers: ['rl:icons'] }).some(feature => feature.id === mark.id)) return;
    const bounds = canvas.getBoundingClientRect();
    return { x: bounds.left + point.x, y: bounds.top + point.y };
  });
  const position = await location.jsonValue();
  await page.mouse.click(position.x, position.y);
  await reading.and(page.locator('[aria-pressed="true"]')).waitFor();
  await reading.click();
  const ring = await page.evaluate(() => {
    const map = window.atlasTestMap;
    const point = map.project([-72.9926, 41.996 + 79 / 111195]);
    const canvas = map.getCanvas().getBoundingClientRect();
    return { x: canvas.left + point.x, y: canvas.top + point.y };
  });
  await page.mouse.click(ring.x, ring.y);
  const fog = reports.getByRole('button', { name: /Fog boundary/ });
  await fog.and(page.locator('[aria-pressed="true"]')).waitFor();
  await fog.click();
  const shapes = await page.evaluate(async () => {
    const { features } = await window.atlasTestMap.getSource('observations-areas').getData();
    return features.filter(feature => feature.properties.type === 'position-error').map(feature => feature.properties.color);
  });
  assert.equal(shapes.length, 2, 'Only point detections draw position uncertainty');
  await page.waitForFunction(() => {
    const map = window.atlasTestMap;
    return map.queryRenderedFeatures({ layers: ['rl:icons'] }).some(feature =>
      feature.properties._rl_label === 'Meadow trail from the quadcopter' && feature.properties._rl_height > 100);
  });
  assert.equal(await reports.getByRole('listitem').count(), 9);
  for (const [name, altitude, elevation, coordinates] of [
    [/Meadow trail from the quadcopter/, 400, -42, /72\.99240° W, 41\.99750° N/],
    [/Tree line from the fixed wing/, 450, -31, /72\.99500° W, 42\.00040° N/]
  ]) {
    const airborne = reports.getByRole('button', { name });
    await airborne.click();
    assert.match(await airborne.innerText(), new RegExp('Observer altitude · ' + altitude + ' m WGS84'));
    assert.match(await airborne.innerText(), coordinates);
    assert.match(await airborne.innerText(), new RegExp('Elevation · ' + elevation + '° ± 4°'));
    await page.waitForFunction(() => {
      const map = window.atlasTestMap;
      return map.queryRenderedFeatures({ layers: ['observations-areas-elevation'] })
        .some(feature => feature.properties.altitude > 100);
    });
    await airborne.click();
  }
  for (const label of ['Point ·', 'Bearing ·', 'Bearing + range ·', 'Range only ·', 'Area ·']) {
    await reports.getByText(label, { exact: false }).first().waitFor();
  }
  const thread = reports.getByRole('button', { name: /Cloud bank/ });
  assert.equal(await thread.count(), 1);
  assert.match(await thread.innerText(), /365 ± 2 m/);
  await thread.click();
  const history = page.getByRole('region', { name: 'Thread history' });
  await history.getByText('Range only · 365 ± 2 m', { exact: true }).waitFor();
  assert.deepEqual(await history.locator('li span').allTextContents(),
    [400, 380, 365].map(value => 'Range only · ' + value + ' ± 2 m'));
  await thread.click();
  await page.getByLabel('Points', { exact: true }).uncheck();
  await waitForPoints(0);
  await reading.hover();
  await waitForPoints(1);
  await page.getByRole('heading', { name: 'Observations' }).hover();
  await waitForPoints(0);
  await reading.click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download attachment' }).click();
  const photo = await readFile(await (await download).path());
  assert.equal(photo.subarray(0, 15).toString(), 'P5\n256 256\n255\n');
  await page.getByRole('button', { name: 'Assets', exact: true }).click();
  await page.getByRole('button', { name: /^Sensor / }).click();
  await waitForPoints(1);
  console.log('Verified map selection, airborne placement, uncertainty geometry, feed visibility and attachment bytes.');
} finally {
  await browser.close();
}
