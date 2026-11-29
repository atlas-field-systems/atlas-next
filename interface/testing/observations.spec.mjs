import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { setInitialMapPreferences } from './map-preferences.mjs';

const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage();
  await setInitialMapPreferences(page, { basemap: 'dark', terrain: false });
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
  for (const [label, longitude, latitude] of [
    ['Meadow trail from the quadcopter', -72.99040, 41.99787],
    ['Tree line from the fixed wing', -72.99779, 41.99981],
    ['Rain curtain', -72.99429, 42.00043],
    ['Meadow survey', -72.99790, 41.99487],
    ['Fog boundary', -72.99260, 41.99600]
  ]) {
    await page.waitForFunction(({ label, longitude, latitude }) => {
      const map = window.atlasTestMap;
      return map.queryRenderedFeatures({ layers: ['rl:icons'] }).some(feature => {
        const [x, y] = feature.geometry.coordinates;
        return feature.properties._rl_label === label &&
          Math.abs(x - longitude) < 0.00008 && Math.abs(y - latitude) < 0.00008;
      });
    }, { label, longitude, latitude });
  }
  assert.equal(await reports.getByRole('listitem').count(), 10);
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
  await page.getByRole('button', { name: 'Observations', exact: true }).click();
  for (const [name, origin, altitude] of [
    [/Meadow trail from the quadcopter/, [-72.9924, 41.9975], 410],
    [/Tree line from the fixed wing/, [-72.995, 42.0004], 460]
  ]) {
    await reports.getByRole('button', { name }).click();
    await page.waitForFunction(async ({ origin, altitude }) => {
      const map = window.atlasTestMap;
      const { features } = await map.getSource('observations-areas').getData();
      const guide = features.filter(feature => feature.properties.type === 'elevation-guide');
      const atOrigin = guide.filter(feature => {
        const [x, y] = feature.geometry.coordinates;
        return Math.abs(x - origin[0]) < 0.0000001 && Math.abs(y - origin[1]) < 0.0000001 &&
          feature.properties.altitude > altitude;
      });
      const endpoints = guide.filter(feature => feature.properties.altitude === 0.25);
      const sector = features.find(feature => feature.properties.type === 'bearing-range' &&
        feature.properties.observationKey === guide[0]?.properties.observationKey);
      return atOrigin.length === 1 && atOrigin[0].properties.origin && endpoints.length === 4 && sector &&
        endpoints.every(endpoint => sector.geometry.coordinates[0].some(([longitude, latitude]) => {
          const [x, y] = endpoint.geometry.coordinates;
          return Math.abs(x - longitude) < 0.0000001 && Math.abs(y - latitude) < 0.0000001;
        }));
    }, { origin, altitude });
    await reports.getByRole('button', { name }).click();
  }
  await page.evaluate(() => window.atlasTestMap.jumpTo({ zoom: 14 }));
  await reports.getByRole('button', { name: /Unranged sighting from the fixed wing/ }).click();
  // Finish user interactions before enabling the terrain mesh on the software renderer.
  await page.setViewportSize({ width: 860, height: 560 });
  // Use a real raster DEM layer with a flat 400 m surface so the descending
  // ray has a predictable intersection independent of external terrain tiles.
  const tile = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'rgb(1, 150, 64)';
    ctx.fillRect(0, 0, 256, 256);
    return canvas.toDataURL().split(',')[1];
  });
  await page.route('**/observation-test-dem/**', route =>
    route.fulfill({ contentType: 'image/png', body: Buffer.from(tile, 'base64') }));
  await page.evaluate(() => {
    const map = window.atlasTestMap;
    map.addSource('observation-test-dem', {
      type: 'raster-dem', encoding: 'mapbox', tileSize: 256, maxzoom: 12,
      tiles: [location.origin + '/observation-test-dem/{z}/{x}/{y}.png']
    });
    map.setTerrain({ source: 'observation-test-dem' });
  });
  await page.waitForFunction(async () => {
    const map = window.atlasTestMap;
    const { features } = await map.getSource('observations-areas').getData();
    const guides = features.filter(feature => feature.properties.type === 'elevation-guide');
    if (map.queryTerrainElevation([-72.995, 42.0004]) !== 400) return false;
    return guides.some(guide => guide.geometry.coordinates[1] > 42 && guide.properties.altitude === 400.25) &&
      guides.every(guide => guide.properties.altitude >= 400);
  }, undefined, { polling: 250, timeout: 60_000 });
  console.log('Verified detection-zone placement, four ground-sector edges, map selection, feed visibility and attachments.');
} finally {
  await browser.close();
}
