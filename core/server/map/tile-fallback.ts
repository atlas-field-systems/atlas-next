import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import { VectorTile } from '@mapbox/vector-tile';
import GeoJSONVT, { type LegacyTile } from 'geojson-vt';
import { PbfReader } from 'pbf';
import sharp from 'sharp';
import { fromGeojsonVt } from 'vt-pbf';
import type { TileKind } from './world-layer.ts';

const compress = promisify(gzip);
const decompress = promisify(gunzip);
type Tile = { z: number; x: number; y: number };

async function vectorChild(bytes: Uint8Array, parent: Tile, child: Tile) {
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

function terrainChild(bytes: Uint8Array, parent: Tile, child: Tile) {
  const scale = 2 ** (child.z - parent.z);
  const size = 512;
  const left = Math.floor((child.x / scale - parent.x) * size);
  const top = Math.floor((child.y / scale - parent.y) * size);
  const width = Math.max(1, size / scale);
  // Nearest-neighbor sampling and lossless encoding preserve the packed Terrarium height values.
  return sharp(bytes, { limitInputPixels: size ** 2 }).extract({ left, top, width, height: width })
    .resize(size, size, { kernel: 'nearest' }).webp({ lossless: true }).toBuffer();
}

export async function overzoomTile(kind: TileKind, bytes: Uint8Array, parent: Tile, child: Tile) {
  return kind === 'vector' ? vectorChild(bytes, parent, child) : terrainChild(bytes, parent, child);
}
