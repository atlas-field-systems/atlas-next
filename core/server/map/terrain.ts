import sharp from 'sharp';
import { tileAtZoom, type TileCoordinate } from './tile-coordinate.ts';

export type Point = { latitude: number; longitude: number };
export type TerrainSample = { orthometricHeight: number; resolution: number; source: string };
export type ReadTerrainTile = (tile: TileCoordinate) => Promise<Uint8Array | undefined>;

export const tileSize = 512;
export const maxTerrainZoom = 24;
export const mercatorLatitude = Math.atan(Math.sinh(Math.PI)) * 180 / Math.PI;
export const equatorialCircumference = 2 * Math.PI * 6378137;

export const tileResolution = (zoom: number) => equatorialCircumference / (2 ** zoom * tileSize);

export function mercator({ latitude, longitude }: Point) {
  const radians = latitude * Math.PI / 180;
  return {
    x: ((longitude + 180) / 360) % 1,
    y: Math.max(0, Math.min(1, (1 - Math.asinh(Math.tan(radians)) / Math.PI) / 2)),
    scale: Math.cos(radians)
  };
}

async function terrainPixels(bytes: Uint8Array) {
  const image = sharp(bytes, { limitInputPixels: tileSize ** 2 });
  const { format, width, height } = await image.metadata();
  if (format !== 'webp' || width !== tileSize || height !== tileSize)
    throw new Error('Expected a 512 by 512 WebP Terrarium tile');
  return image.toColourspace('srgb').ensureAlpha().raw().toBuffer();
}

function hasTerrain(pixels: Buffer, pixel: number) {
  return pixels[pixel + 3] !== 0;
}

export function terrariumHeight(pixels: Buffer, pixel: number) {
  if (hasTerrain(pixels, pixel)) return pixels[pixel] * 256 + pixels[pixel + 1] + pixels[pixel + 2] / 256 - 32768;
}

export function mapterhornWins(zoom: number, datasetResolution: number, scale = 1) {
  return tileResolution(zoom) * scale <= datasetResolution;
}

export function terrainWebp(pixels: Buffer) {
  return sharp(pixels, { raw: { width: tileSize, height: tileSize, channels: 4 } }).webp({ lossless: true }).toBuffer();
}

export async function* finestTerrainTiles<T>(maxZoom: number, atZoom: (zoom: number) => Iterable<{ tile: TileCoordinate; value: T }>,
  readTile: ReadTerrainTile) {
  for (let zoom = maxZoom; zoom >= 0; zoom--) {
    for (const { tile, value } of atZoom(zoom)) {
      const bytes = await readTile(tile);
      if (!bytes) continue;
      const pixels = await terrainPixels(bytes).catch(() => undefined);
      if (pixels) yield { tile, value, bytes, pixels };
    }
  }
}

export async function composeTerrainTile(child: TileCoordinate, maxZoom: number, readTile: ReadTerrainTile) {
  const count = tileSize ** 2;
  const zooms = new Uint8Array(count);
  let pixels: Buffer | undefined;
  let unfilled = count;
  let exact: Uint8Array | undefined;
  for await (const layer of finestTerrainTiles(Math.min(child.z, maxZoom),
    z => unfilled ? [{ tile: tileAtZoom(child, z), value: undefined }] : [], readTile)) {
    const { tile, bytes, pixels: source } = layer;
    if (tile.z === child.z) {
      exact = bytes;
      pixels = source;
      for (let index = 0; index < count; index++) {
        if (hasTerrain(source, index * 4)) {
          zooms[index] = tile.z + 1;
          unfilled--;
        }
      }
      continue;
    }
    pixels ??= Buffer.alloc(count * 4);
    const scale = 2 ** (child.z - tile.z);
    const left = (child.x - tile.x * scale) * tileSize;
    const top = (child.y - tile.y * scale) * tileSize;
    for (let row = 0; row < tileSize; row++) {
      const sourceRow = Math.floor((top + row + 0.5) / scale) * tileSize;
      for (let column = 0; column < tileSize; column++) {
        const index = row * tileSize + column;
        if (zooms[index]) continue;
        const offset = (sourceRow + Math.floor((left + column + 0.5) / scale)) * 4;
        if (!hasTerrain(source, offset)) continue;
        source.copy(pixels, index * 4, offset, offset + 4);
        zooms[index] = tile.z + 1;
        unfilled--;
        exact = undefined;
      }
    }
  }
  if (pixels) return { pixels, zooms, exact };
}
