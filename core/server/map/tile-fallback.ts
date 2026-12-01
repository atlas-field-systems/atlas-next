import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import { VectorTile } from '@mapbox/vector-tile';
import GeoJSONVT, { type LegacyTile } from 'geojson-vt';
import { PbfReader } from 'pbf';
import { fromGeojsonVt } from 'vt-pbf';
import type { TileCoordinate } from './tile-coordinate.ts';

const compress = promisify(gzip);
const decompress = promisify(gunzip);

export async function overzoomVectorTile(bytes: Uint8Array, parent: TileCoordinate, child: TileCoordinate) {
  const vector = new VectorTile(new PbfReader(await decompress(bytes)));
  const layers: [string, LegacyTile][] = [];
  for (const [name, layer] of Object.entries(vector.layers)) {
    const features = Array.from({ length: layer.length }, (_, i) => layer.feature(i).toGeoJSON(parent.x, parent.y, parent.z));
    const tiles = new GeoJSONVT({ type: 'FeatureCollection', features }, { indexMaxZoom: 0, tolerance: 0, buffer: 128 });
    const tile = tiles.getTile(child.z, child.x, child.y);
    if (tile?.features.length) layers.push([name, tile]);
  }
  return compress(fromGeojsonVt(Object.fromEntries(layers), { version: 2 }));
}
