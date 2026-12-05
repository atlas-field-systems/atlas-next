import assert from 'node:assert/strict';
import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { isObservationArea } from '@atlas/protocol';
import { isRecord } from '../../../shared/record.ts';


export async function installTerrainFixtures(dataDir: string) {
  // Fixture encodes 121.5 m ellipsoid height in detail patch (zoom 6 tile 32/31)
  // and 13.75 m ellipsoid height in the world tile around (0, 0).
  for (const [path, fixture] of [
    ['tiles/terrain/0/0/0.webp', 'terrain-world.webp'],
    ['tiles/terrain/6/32/31.webp', 'terrain-detail.webp'],
    ['geoid/egm2008.tif', 'test-geoid.tif'],
  ]) {
    const destination = join(dataDir, 'map', 'world', path);
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(new URL('../map/fixtures/' + fixture, import.meta.url), destination);
  }
}

export function stripObservationArea(row: unknown) {
  assert.ok(isRecord(row) && isObservationArea(row.area));
  const { area: _area, ...rest } = row;
  return rest;
}
